"use client";
/**
 * 坊市（v3.65.0）· 右侧书口独立入口，只此一处。
 * 定年景开市、看今日行情与工钱、盘点每旬涨落、查价梯。
 * 不再藏在互动抽屉里，也不在任何角色卡内出现。
 */
import { useCallback, useEffect, useState } from "react";

type Props = {
  sessionId: string | null;
  onChanged?: () => void;
};

type Wage = { id: string; label: string; monthly: number; daily: number };
type MarketView = {
  started: boolean; preset: string; presetLabel: string; H: number; round: number; wallet: number; currency: string;
  walletLine: string; wageIndex: number; warmth: string; qualityHint: string; wages: Wage[];
  bulletin: string[]; notice: string[]; ladder: Array<{ category: string; unit: string; cells: string[] }>;
  presets: Array<{ id: string; label: string; H: number; desc: string }>; openingPurse: number; lastTickDay: number;
};

export function MarketPanel({ sessionId, onChanged }: Props) {
  const [view, setView] = useState<MarketView | null>(null);
  const [err, setErr] = useState("");
  const [presetPick, setPresetPick] = useState("normal");
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showNotice, setShowNotice] = useState(false);

  const load = useCallback(async () => {
    if (!sessionId) return;
    try {
      const r = await fetch(`/api/game/world/market?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" }).then((x) => x.json());
      if (r?.ok) { setView(r.view); setErr(""); } else setErr(String(r?.error || "坊市还没开门"));
    } catch { setErr("坊市没取到——稍后再看"); }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);

  const startMarket = async () => {
    if (!sessionId || starting) return;
    setStarting(true);
    try {
      const r = await fetch("/api/game/world/market", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, action: "start", preset: presetPick }) }).then((x) => x.json());
      if (r?.ok) { setView(r.view); setErr(""); onChanged?.(); } else setErr(String(r?.error || "开市没成"));
    } catch { setErr("开市没成——再试一次"); } finally { setStarting(false); }
  };

  const tickMarket = async () => {
    if (!sessionId || !view || busy) return;
    setBusy(true);
    try {
      const r = await fetch("/api/game/world/market", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, action: "tick", day: view.round || 1 }) }).then((x) => x.json());
      if (r?.ok) { setView(r.view); setErr(""); onChanged?.(); } else setErr(String(r?.error || "盘点没成"));
    } catch { setErr("盘点没成——再试一次"); } finally { setBusy(false); }
  };

  if (!sessionId) return <div className="mk-root"><p className="mk-dim">还没有进行中的故事——先开一局再来逛坊市。</p></div>;

  return (
    <div className="mk-root" data-testid="market-panel">
      {err && <p className="mk-err" role="alert">{err}</p>}
      {!view && !err && <p className="mk-dim">正在翻坊市的牌价册…</p>}

      {view && (
        <>
          <section className="mk-hero">
            <div className="mk-hero-copy">
              <span className="mk-eyebrow">灵石明码实价</span>
              <h3>{view.started ? `${view.presetLabel} · 今日行情 ×${view.H.toFixed(2)}` : "开市：先定这一年的年景"}</h3>
              <p>{view.started ? `今天是第 ${view.round || 1} 日；每旬十日随世道起落一次。` : "年景一经选定即锁卷；此后行情只按告示上的世道事件每旬变动，谁也不能花钱改价。"}</p>
            </div>
            <div className="mk-wallet" aria-label="你的钱囊">
              <span>你的钱囊</span>
              <b>{view.wallet}<small> 灵石</small></b>
            </div>
          </section>

          {!view.started && (
            <section className="mk-open">
              <div className="mk-presets">
                {view.presets.map((p) => (
                  <button key={p.id} type="button" className={`mk-preset${presetPick === p.id ? " is-on" : ""}`} aria-pressed={presetPick === p.id} onClick={() => setPresetPick(p.id)}>
                    <b>{p.label}</b>
                    <span className="mk-preset-x">行情 ×{p.H.toFixed(2)}</span>
                    <em>{p.desc}</em>
                  </button>
                ))}
              </div>
              <div className="mk-actions">
                <button type="button" className="mk-primary" disabled={starting} onClick={() => void startMarket()}>{starting ? "正在开市…" : "就这样开市"}</button>
                <button type="button" className="mk-ghost" onClick={() => setShowNotice((s) => !s)} aria-expanded={showNotice}>{showNotice ? "收起告示" : "看开市告示"}</button>
                <span className="mk-hint">开市盘缠 {view.openingPurse} 灵石 · 老存档沿用原钱囊</span>
              </div>
              {showNotice && <ul className="mk-notice">{view.notice.map((l, i) => <li key={i}>{l}</li>)}</ul>}
            </section>
          )}

          {view.started && (
            <section className="mk-live">
              <div className="mk-stats">
                <div><span>今日行情</span><b>×{view.H.toFixed(2)}</b><em>{view.presetLabel}</em></div>
                <div><span>钱囊</span><b>{view.wallet} 灵石</b><em>不可透支</em></div>
                <div><span>工钱指数</span><b>×{view.wageIndex.toFixed(2)}</b><em>市面{view.warmth}</em></div>
                <div><span>新货成色</span><b>{view.qualityHint}</b><em>品相系数</em></div>
              </div>

              {view.bulletin.length > 0 && (
                <div className="mk-bulletin" role="status">
                  <b>坊市告示</b>
                  {view.bulletin.map((b, i) => <p key={i}>{b}</p>)}
                </div>
              )}

              <div className="mk-actions">
                <button type="button" className="mk-ghost" disabled={busy} onClick={() => void tickMarket()}>{busy ? "盘点中…" : "盘点市面"}</button>
                <button type="button" className="mk-ghost" onClick={() => setShowNotice((s) => !s)} aria-expanded={showNotice}>{showNotice ? "收起告示" : "看开市告示"}</button>
                <span className="mk-hint">上次盘点：第 {view.lastTickDay} 日</span>
              </div>
              {showNotice && <ul className="mk-notice">{view.notice.map((l, i) => <li key={i}>{l}</li>)}</ul>}

              <details className="mk-more" open>
                <summary>各行事工钱</summary>
                <div className="mk-wages">
                  {view.wages.map((w) => (
                    <div key={w.id} className="mk-wage"><span>{w.label}</span><b>月 {w.monthly}</b><em>日 {w.daily}</em></div>
                  ))}
                </div>
              </details>

              <details className="mk-more">
                <summary>万物价梯（每样货的凡品到仙品）</summary>
                <div className="mk-table-wrap">
                  <table className="mk-table">
                    <thead><tr><th>类别</th><th>凡品</th><th>下品</th><th>中品</th><th>上品</th><th>极品</th><th>仙品</th></tr></thead>
                    <tbody>
                      {view.ladder.map((row) => (
                        <tr key={row.category}><td>{row.category}<small>/{row.unit}</small></td>{row.cells.map((c, i) => <td key={i}>{c}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </section>
          )}
        </>
      )}
    </div>
  );
}
