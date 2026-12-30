"use client";
/**
 * JusticeOfficeBoard —— 巡守卫所「职位与升迁表」与「堂上官席」展示组件
 *
 * 口径：非玩家进行——这里没有任何任免按钮，玩家只看官职链、真人角色卡背景、履历、
 * 求职簿与自动铨选日志；点卡只看详细背景小传与升迁履历。
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

export type CareerHolder = {
  name: string;
  gender: string;
  age: number | null;
  leaning: string;
  leaningLabel: string;
  role: string;
  title: string;
  background: string;
  appearance: string;
  personality: string;
  speech: string;
  core: { want: string; fear: string; toward: string };
  avatarUrl: string;
  portraitSrc: string;
  appointedRound: number;
  careerHistory: Array<{ round: number; title: string; note: string }>;
  isApplicant: boolean;
  aspireChain?: string;
};

export type OfficeRankCell = {
  postId: string; title: string; rank: number; rankLabel: string; duty: string;
  holder: CareerHolder | null;
  recentFallen?: { name: string; postTitle: string; round: number } | null;
};

export type OfficeViewData = {
  initialized: boolean;
  highSeats: Array<{
    postId: string; postTitle: string; rankLabel: string; duty: string;
    chainId: string; chainName: string; chainColor: string; holder: CareerHolder | null;
  }>;
  chains: Array<{ id: string; name: string; motto: string; color: string; ranks: OfficeRankCell[] }>;
  applicants: CareerHolder[];
  logs: Array<{ round: number; kind: string; postId?: string; postTitle: string; name: string; text: string }>;
  fallen: Array<{ name: string; postTitle: string; round: number }>;
  judge: { name: string; title: string; leaning: string; leaningLabel: string; leaningNote: string; avatarUrl: string } | null;
  advisor: { name: string; title: string; leaning: string; leaningLabel: string; speech: string; background: string; avatarUrl: string } | null;
};

type Selected = { holder: CareerHolder; rankLabel?: string; postDuty?: string };

const LOG_KIND_LABEL: Record<string, string> = {
  appoint: "拜授", promote: "升任", hire: "入职", generate: "按需补造", fallen: "故缺", apply: "投帖",
};

export function OfficialAvatar({ name, url, size = 44, square = false }: { name: string; url?: string; size?: number; square?: boolean }) {
  const [err, setErr] = useState(false);
  const showImg = Boolean(url) && !err;
  return (
    <span
      className={`of-avatar${square ? " sq" : ""}${showImg ? " has-img" : ""}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {showImg
        ? <img src={url} alt={name} onError={() => setErr(true)} />
        : <i>{(name || "官").slice(0, 1)}</i>}
    </span>
  );
}

export function OfficialDetailModal({ selected, onClose }: { selected: Selected | null; onClose: () => void }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  if (!selected || !mounted) return null;
  const { holder: h, rankLabel, postDuty } = selected;
  return createPortal(
    <div className="of-modal-mask" data-testid="official-detail-mask" onClick={onClose}>
      <section className="of-detail" role="dialog" aria-modal="true" aria-label={`${h.name}的人物档案`} onClick={(e) => e.stopPropagation()}>
        <header className="of-detail-head">
          <OfficialAvatar name={h.name} url={h.avatarUrl} size={88} square />
          <div className="of-detail-title">
            <span className="of-kicker">{h.isApplicant ? "投募求职簿 · 在册候缺" : `现任官职 · ${h.role}`}</span>
            <h2>{h.name} <small>{h.gender}{h.age ? ` · ${h.age} 岁` : ""}</small></h2>
            <div className="of-tag-row">
              <span className="of-lean-tag" data-lean={h.leaning}>{h.leaningLabel}</span>
              {rankLabel && <span className="of-rank-tag">{rankLabel}</span>}
            </div>
          </div>
          <button type="button" className="of-close-btn" onClick={onClose} aria-label="关闭人物档案">✕</button>
        </header>
        <div className="of-detail-body">
          <div className="of-sec">
            <h4>背景小传</h4>
            <p className="of-bio">{h.background || "暂无背景记述"}</p>
          </div>
          {postDuty && (
            <div className="of-sec compact">
              <h4>现职司掌</h4>
              <p>{postDuty}</p>
            </div>
          )}
          <div className="of-sec-grid">
            <div className="of-sec"><h4>外貌衣着</h4><p>{h.appearance || "—"}</p></div>
            <div className="of-sec"><h4>性情为人</h4><p>{h.personality || "—"}</p></div>
            <div className="of-sec"><h4>说话口吻</h4><p>{h.speech || "—"}</p></div>
            <div className="of-sec"><h4>心之所向</h4><p>想要：{h.core?.want || "—"}<br />所惧：{h.core?.fear || "—"}<br />待人：{h.core?.toward || "—"}</p></div>
          </div>
          {h.isApplicant && h.aspireChain && (
            <p className="of-aspire">求职志向：{h.aspireChain}（第 1 阶出缺时优先对岗补入，从小做起）</p>
          )}
          <div className="of-sec">
            <h4>仕途履历（从小做起）</h4>
            {h.careerHistory.length ? (
              <ol className="of-career-line">
                {h.careerHistory.map((it, idx) => (
                  <li key={`${it.title}-${idx}`}>
                    <b>{it.title}</b>
                    <span>{it.note}</span>
                    {idx < h.careerHistory.length - 1 && <em>→</em>}
                  </li>
                ))}
              </ol>
            ) : <p className="of-muted">尚未入仕——正在求职簿投帖候缺，一旦第 1 阶有空缺便从这里入门。</p>}
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}

/** 公堂案卷坞顶部的堂上官席条：真人法官 + 五路高职代表全是真角色卡 */
export function CourtBenchStrip({
  office,
  onSelect,
  onOpenBoard,
}: {
  office?: OfficeViewData | null;
  onSelect: (s: Selected) => void;
  onOpenBoard: () => void;
}) {
  const judgeSeat = office?.highSeats?.find((s) => s.postId === "judge");
  const others = (office?.highSeats || []).filter((s) => s.postId !== "judge");
  return (
    <div className="of-bench-strip" data-testid="court-bench-strip">
      <div className="of-judge-card">
        {judgeSeat?.holder ? (
          <button
            type="button"
            className="of-judge-btn"
            data-official={judgeSeat.holder.name}
            onClick={() => onSelect({ holder: judgeSeat.holder!, rankLabel: judgeSeat.rankLabel, postDuty: judgeSeat.duty })}
          >
            <OfficialAvatar name={judgeSeat.holder.name} url={judgeSeat.holder.avatarUrl} size={54} square />
            <span className="of-judge-txt">
              <small>真人法官 · 主审推官</small>
              <b>{judgeSeat.holder.name} <em>{judgeSeat.holder.leaningLabel}</em></b>
              <i>{office?.judge?.leaningNote}</i>
            </span>
          </button>
        ) : (
          <span className="of-judge-empty">主审推官出缺补任中</span>
        )}
      </div>
      <div className="of-seat-chips">
        {others.map((s) => (
          <button
            key={s.postId}
            type="button"
            className="of-seat-chip"
            data-official={s.holder?.name || "vacant"}
            title={`${s.postTitle}：${s.holder?.background || "暂缺"}`}
            onClick={() => s.holder && onSelect({ holder: s.holder, rankLabel: s.rankLabel, postDuty: s.duty })}
          >
            {s.holder ? <OfficialAvatar name={s.holder.name} url={s.holder.avatarUrl} size={34} /> : <span className="of-seat-vac">缺</span>}
            <span>
              <small>{s.postTitle}</small>
              <b>{s.holder?.name || "候补"}</b>
            </span>
          </button>
        ))}
      </div>
      <button type="button" className="of-open-board-btn" onClick={onOpenBoard} data-testid="open-career-from-court">
        职位与升迁表
      </button>
    </div>
  );
}

/** 完整职位与升迁表：6 链 × 3 阶矩阵 + 求职簿 + 铨选日志（非玩家进行） */
export function OfficeBoard({
  office,
  onRefresh,
  refreshing,
}: {
  office?: OfficeViewData | null;
  onRefresh?: () => void;
  refreshing?: boolean;
}) {
  const [selected, setSelected] = useState<Selected | null>(null);

  if (!office) {
    return <div className="of-board-empty">正在点卯核对职官名册……</div>;
  }

  return (
    <div className="of-board" data-testid="office-board">
      <div className="of-board-intro">
        <div>
          <h3 className="of-board-title">巡守卫所 · 职位与升迁表 <span className="of-auto-seal">自动铨选 · 非玩家任免</span></h3>
          <p className="of-board-desc">
            左低右高：第 1 阶小吏当差 → 第 2 阶执事历练 → 第 3 阶堂上高席。某官身故或出缺，先由下一阶在世真人积功升任，腾出的下层再逐级向下补；第 1 阶从「投募求职簿」招真人入职。<b>只有当上下无人可升、求职簿也无人时</b>，才按需生成一位出身性情类似旧任的人顶替进来。点任意卡片看完整背景与履历。
          </p>
        </div>
        {onRefresh && (
          <button type="button" className="of-refresh-btn" disabled={refreshing} onClick={onRefresh}>
            {refreshing ? "核对中…" : "点卯刷新"}
          </button>
        )}
      </div>

      {/* 升迁矩阵 */}
      <div className="of-matrix" role="table" aria-label="职位升迁矩阵">
        <div className="of-mrow of-mhead" role="row">
          <div className="of-chain-head">仕途链</div>
          <div>第 1 阶 · 从小做起</div>
          <div className="of-col-arrow">第 2 阶 · 历练执事</div>
          <div className="of-col-arrow">第 3 阶 · 堂上高席</div>
        </div>
        {office.chains.map((ch) => (
          <div key={ch.id} className="of-mrow of-mbody-row" role="row" data-chain={ch.id} style={{ ["--chain-color" as string]: ch.color }}>
            <div className="of-chain-label">
              <b>{ch.name}</b>
              <small>{ch.motto}</small>
            </div>
            {ch.ranks.map((r, idx) => (
              <div key={r.postId} className={`of-cell${idx > 0 ? " of-cell-arrow" : ""}`}>
                {r.holder ? (
                  <button
                    type="button"
                    className={`of-post-card${r.rank === 3 ? " is-high" : ""}`}
                    data-post={r.postId}
                    data-holder={r.holder.name}
                    onClick={() => setSelected({ holder: r.holder!, rankLabel: r.rankLabel, postDuty: r.duty })}
                  >
                    <OfficialAvatar name={r.holder.name} url={r.holder.avatarUrl} size={r.rank === 3 ? 46 : 38} square={r.rank === 3} />
                    <span className="of-post-txt">
                      <small>{r.title} <i>{r.holder.leaningLabel}</i></small>
                      <b>{r.holder.name}</b>
                      <em>{r.holder.careerHistory.length > 1 ? `历任 ${r.holder.careerHistory.length} 阶` : "本岗上任"}</em>
                    </span>
                  </button>
                ) : (
                  <div className="of-post-vacant" data-post={r.postId}>
                    <b>{r.title} · 出缺</b>
                    <small>{r.recentFallen ? `前任 ${r.recentFallen.name} 已故` : "正由下阶递补"}</small>
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* 求职簿 + 日志 */}
      <div className="of-board-bottom">
        <section className="of-pool-box" data-testid="applicant-pool">
          <h4 className="of-sub-h">投募求职簿 <small>{office.applicants.length} 人在候</small></h4>
          <p className="of-mini-note">已递名帖、尚未入仕的真实角色卡；第 1 阶小吏出缺时优先按志向入职，从底层做起。</p>
          <div className="of-applicant-grid">
            {office.applicants.length === 0 ? (
              <p className="of-muted">求职簿暂空——若此时底层也缺人，将按需生成新人来投差。</p>
            ) : office.applicants.map((a) => (
              <button
                key={a.name}
                type="button"
                className="of-app-card"
                data-applicant={a.name}
                onClick={() => setSelected({ holder: a })}
              >
                <OfficialAvatar name={a.name} url={a.avatarUrl} size={36} />
                <span>
                  <b>{a.name}</b> <em>{a.leaningLabel}</em>
                  <small>{a.aspireChain || "候缺"} · {a.age || "?"} 岁</small>
                </span>
              </button>
            ))}
          </div>
          {office.fallen.length > 0 && (
            <div className="of-fallen-row">
              <span>故去卸任：</span>
              {office.fallen.map((f) => <em key={`${f.name}-${f.round}`}>{f.name}（原{f.postTitle}）</em>)}
            </div>
          )}
        </section>

        <section className="of-log-box" data-testid="career-log-list">
          <h4 className="of-sub-h">铨选升迁录 <small>最新 {Math.min(office.logs.length, 12)} 条</small></h4>
          <ul className="of-log-list">
            {office.logs.slice(0, 12).map((l, i) => (
              <li key={`${l.round}-${i}`} data-kind={l.kind}>
                <span className={`of-log-kind k-${l.kind}`}>{LOG_KIND_LABEL[l.kind] || "记录"}</span>
                <div><b>第 {l.round} 轮</b> · {l.text}</div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <OfficialDetailModal selected={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
