"use client";

/**
 * 掷骰前的短裁定卡（v3.80.0 · 跑团桌面）
 *
 * 玩家声明行动后，规则层先摊开：这件事值不值得掷骰、成功率几成、把握来自哪里、
 * 骰子只管到哪一步、最坏要付什么。玩家可以「确认·掷骰」、退回「改声明」或「取消」。
 * 骰点此时已由服务端在这同一拍里定下（forcedD100），确认只是揭盅，不重抽。
 */

import { oddsFill, rateWords, signed, type RollPending } from "@/core/game/roll-view";

interface Props {
  pending: RollPending;
  onConfirm: () => void;
  onEdit: () => void;
  onCancel: () => void;
}

export function RollPendingView({ pending: p, onConfirm, onEdit, onCancel }: Props) {
  const rate = Math.max(0, Math.min(100, Math.round(p.successRate)));
  return (
    <div className="zd-pending" role="group" aria-label="掷骰前的裁定">
      <div className="zd-odds">
        <div className="zd-odds-head">
          <span className="zd-odds-n zd-num">{rate}<i>%</i></span>
          <span className="zd-odds-w">{rateWords(rate)}</span>
        </div>
        <div className="zd-odds-bar" aria-hidden>
          <span className="zd-odds-origin" style={{ width: "10%" }} />
          <i style={{ width: `${oddsFill(rate)}%` }} />
        </div>
        <p className="zd-odds-scale"><span>金区 1–10</span><span>大凶 96+</span></p>
      </div>

      {p.reasons.length > 0 && (
        <section className="zd-pending-sec" aria-label="把握与难处">
          <p className="zd-pending-k">把握从哪来 · 难处在哪</p>
          <ul className="zd-pending-why">
            {p.reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </section>
      )}

      {(p.adjustments && p.adjustments.length > 0) || (p.attireTags && p.attireTags.length > 0) ? (
        <section className="zd-pending-sec" aria-label="衣装修正">
          <p className="zd-pending-k">
            衣装读到的
            <span className="zd-tagrow">
              {(p.attireTags || []).map((t) => (
                <span key={t} className="zd-tag-sm">{t}</span>
              ))}
            </span>
          </p>
          {p.adjustments && p.adjustments.length > 0 && (
            <ul className="zd-pending-mod">
              {p.adjustments.map((a, i) => (
                <li key={i}>
                  <span>{a.reason}</span>
                  <em className={a.value >= 0 ? "is-up" : "is-down"}>{signed(a.value)}</em>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {p.stages && p.stages.length > 0 && (
        <section className="zd-pending-sec" aria-label="这件事要走的几步">
          <p className="zd-pending-k">此事要走的几步 · 本轮只推进第一步</p>
          <ol className="zd-pending-stages">
            {p.stages.map((s, i) => (
              <li key={i} className={i === 0 ? "is-now" : ""}>
                <span>{i === 0 ? "本轮" : `${i + 1}`}</span>{s}
              </li>
            ))}
          </ol>
        </section>
      )}

      {p.stakes && (
        <section className="zd-pending-sec">
          <p className="zd-pending-k">成与不成，各意味着什么</p>
          <p className="zd-pending-stakes">{p.stakes}</p>
        </section>
      )}

      {p.note && (
        <p className="zd-pending-note"><span>裁定官</span>{p.note}</p>
      )}

      <p className="zd-pending-foot">
        骰子只定大方向，成败还要看正文里这一拍落到哪。骰还没揭——现在改声明还来得及。
      </p>

      <div className="zd-pending-actions">
        <button type="button" className="zd-btn zd-btn-ghost" onClick={onEdit}>改声明</button>
        <button type="button" className="zd-btn zd-btn-ghost" onClick={onCancel}>取消</button>
        <button type="button" className="zd-btn zd-btn-primary" onClick={onConfirm} autoFocus>
          确认 · 掷骰
        </button>
      </div>
    </div>
  );
}
