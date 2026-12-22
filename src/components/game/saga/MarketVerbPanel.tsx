"use client";
/**
 * 市道 × 通用交互（v3.62.0）
 * 左半：灵石开市告示、今日行情、工钱、价梯；开局可选年景，开市即锁。
 * 右半：对当前角色卡对象的通用动词菜单——渐进式出现，条件不足先灰显写明还差什么。
 * 它是「尝试」的入口：结算由 /api/game/world/verbs 确定性给出，演法再交回主叙事。
 */
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

type Props = {
  sessionId: string;
  targetName: string;
  onClose: () => void;
  onIntent?: (text: string) => void;
};

type Wage = { id: string; label: string; monthly: number; daily: number };
type MarketView = {
  started: boolean; preset: string; presetLabel: string; H: number; round: number; wallet: number; currency: string;
  walletLine: string; wageIndex: number; warmth: string; qualityHint: string; wages: Wage[];
  bulletin: string[]; notice: string[]; ladder: Array<{ category: string; unit: string; cells: string[] }>;
  presets: Array<{ id: string; label: string; H: number; desc: string }>; openingPurse: number; lastTickDay: number;
};
type VerbOpt = { id: string; label: string; group: string; enabled: boolean; reason?: string; fresh?: boolean; hint: string; needsItem?: boolean };
type Packet = {
  ok: boolean; error?: string; me: string; stage: number; stageName: string; stageDesc: string; attempts: number;
  stageWhy?: string[]; relationLabel?: string;
  isPrivate: boolean; giftItems: string[]; recentFacts: string[];
  target: { id: string; name: string; power: number; trust: number; money: number; tell: string; relation?: string };
  menu: { groups: Array<{ name: string; verbs: VerbOpt[] }>; greyCount: number };
  outcome?: { verb: string; status: string; line: string; intent?: string; trustDelta: number; fearDelta: number; moneyDelta: number; itemMoved?: string };
};

const STATUS_LABEL: Record<string, string> = { done: "成了", refused: "没成", caught: "被识破", opened: "已打开这一拍", continued: "待开口" };

export function MarketVerbPanel({ sessionId, targetName, onClose, onIntent }: Props) {
  const [view, setView] = useState<MarketView | null>(null);
  const [mErr, setMErr] = useState("");
  const [presetPick, setPresetPick] = useState("normal");
  const [starting, setStarting] = useState(false);
  const [packet, setPacket] = useState<Packet | null>(null);
  const [pErr, setPErr] = useState("");
  const [busy, setBusy] = useState("");
  const [giftPick, setGiftPick] = useState("");
  const [showNotice, setShowNotice] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  const loadMarket = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/market?sessionId=${encodeURIComponent(sessionId)}`).then((x) => x.json());
      if (r?.ok) { setView(r.view); setMErr(""); } else setMErr(String(r?.error || "市道没取到"));
    } catch { setMErr("市道没取到——关掉再开一次试试"); }
  }, [sessionId]);

  const loadVerbs = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/verbs?sessionId=${encodeURIComponent(sessionId)}&target=${encodeURIComponent(targetName)}`).then((x) => x.json());
      if (r?.ok) { setPacket(r); setPErr(""); if (r.giftItems?.length && !giftPick) setGiftPick(r.giftItems[0]); } else setPErr(String(r?.error || "动词没取到"));
    } catch { setPErr("动词没取到——关掉再开一次试试"); }
  }, [sessionId, targetName, giftPick]);

  useEffect(() => { void loadMarket(); void loadVerbs(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [sessionId, targetName]);

  const startMarket = async () => {
    if (starting) return;
    setStarting(true);
    try {
      const r = await fetch("/api/game/world/market", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, action: "start", preset: presetPick }) }).then((x) => x.json());
      if (r?.ok) { setView(r.view); setMErr(""); } else setMErr(String(r?.error || "开市没成"));
    } catch { setMErr("开市没成——再试一次"); } finally { setStarting(false); }
  };

  const tickMarket = async () => {
    if (!view || busy) return;
    setBusy("tick");
    try {
      const r = await fetch("/api/game/world/market", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, action: "tick", day: view.round || 1 }) }).then((x) => x.json());
      if (r?.ok) { setView(r.view); setMErr(""); } else setMErr(String(r?.error || "盘点没成"));
    } catch { setMErr("盘点没成——再试一次"); } finally { setBusy(""); }
  };

  const act = async (v: VerbOpt) => {
    if (!v.enabled || busy) return;
    setBusy(v.id);
    try {
      const r = await fetch("/api/game/world/verbs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, target: targetName, verb: v.id, itemName: v.id === "gift" ? giftPick || packet?.giftItems?.[0] : v.id === "take" ? packet?.target?.name : undefined }) }).then((x) => x.json());
      if (r?.ok) { setPacket(r); setPErr(""); } else setPErr(String(r?.error || "这一步没走通"));
    } catch { setPErr("这一步没走通——再试一次"); } finally { setBusy(""); }
  };

  const outcome = packet?.outcome;

  if (!mounted) return null;

  return createPortal(
    <div className="mv-panel" role="dialog" aria-label="市道与通用交互">
      <div className="mv-head">
        <div>
          <b>市道 · 通用交互</b>
          <span className="mv-sub">灵石明码实价 · 对「{targetName}」可以试试什么</span>
        </div>
        <button type="button" className="mv-x" onClick={onClose} aria-label="关闭市道面板">✕</button>
      </div>

      <div className="mv-body">
        {/* ── 左：市道 ── */}
        <section className="mv-col mv-market" aria-label="灵石市道">
          {mErr && <p className="mv-err" role="alert">{mErr}</p>}
          {!view && !mErr && <p className="mv-dim">正在翻坊市的牌价册…</p>}
          {view && !view.started && (
            <div className="mv-open">
              <h3>开市：先选这一界的年景</h3>
              <p className="mv-dim">年景一经选定即锁卷；此后行情只按告示上的世道事件每旬变动，谁也不能花钱改价。</p>
              <div className="mv-presets">
                {view.presets.map((p) => (
                  <button key={p.id} type="button" className={`mv-preset ${presetPick === p.id ? "is-on" : ""}`} aria-pressed={presetPick === p.id} onClick={() => setPresetPick(p.id)}>
                    <b>{p.label}</b>
                    <span>行情 ×{p.H.toFixed(2)}</span>
                    <em>{p.desc}</em>
                  </button>
                ))}
              </div>
              <button type="button" className="mv-primary" disabled={starting} onClick={() => void startMarket()}>{starting ? "正在开市…" : "就这样开市"}</button>
              <ul className="mv-notice-list">{view.notice.map((l, i) => <li key={i}>{l}</li>)}</ul>
              <p className="mv-dim">新入世盘缠按告示为 {view.openingPurse} 灵石；老存档沿用原钱囊（现有 {view.walletLine}）。</p>
            </div>
          )}
          {view && view.started && (
            <>
              <div className="mv-stats">
                <div className="mv-stat"><span>今日行情</span><b>×{view.H.toFixed(2)}</b><em>{view.presetLabel}</em></div>
                <div className="mv-stat"><span>你的钱囊</span><b>{view.wallet} 灵石</b><em>不可透支</em></div>
                <div className="mv-stat"><span>工钱指数</span><b>{view.wageIndex.toFixed(2)}</b><em>市面{view.warmth}</em></div>
                <div className="mv-stat"><span>新货成色</span><b>{view.qualityHint}</b><em>品相系数</em></div>
              </div>
              {view.bulletin.length > 0 && (
                <div className="mv-bulletin" role="status">
                  {view.bulletin.map((b, i) => <p key={i}>📜 {b}</p>)}
                </div>
              )}
              <div className="mv-tools">
                <button type="button" className="mv-ghost" disabled={busy === "tick"} onClick={() => void tickMarket()}>{busy === "tick" ? "看点中…" : "盘点市面（按当前轮次）"}</button>
                <button type="button" className="mv-ghost" onClick={() => setShowNotice((s) => !s)}>{showNotice ? "收起开市告示" : "看开市告示"}</button>
                <span className="mv-dim">每旬十日变一次行情；上次开市：第 {view.lastTickDay} 日</span>
              </div>
              {showNotice && <ul className="mv-notice-list">{view.notice.map((l, i) => <li key={i}>{l}</li>)}</ul>}
              <h4 className="mv-h">各处雇工月俸（随市面同涨同落）</h4>
              <div className="mv-wages">
                {view.wages.map((w) => (
                  <div key={w.id} className="mv-wage"><span>{w.label}</span><b>月俸 {w.monthly}</b><em>日 {w.daily}</em></div>
                ))}
              </div>
              <h4 className="mv-h">今日价梯（下品、标准品相、行情 ×{view.H.toFixed(2)} 前的底价）</h4>
              <div className="mv-table-wrap">
                <table className="mv-table">
                  <thead><tr><th>类别（单位）</th><th>凡品</th><th>下品</th><th>中品</th><th>上品</th><th>极品</th><th>仙品</th></tr></thead>
                  <tbody>
                    {view.ladder.map((row) => (
                      <tr key={row.category}><td>{row.category}/{row.unit}</td>{row.cells.map((c, i) => <td key={i}>{c}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mv-dim">买 = 底价×行情×渠道×铺风（向上取整）；卖 = 同一算式向下取整。渠道：零售×1 · 自家铺进货×0.6 · 本行回收×0.5 · 死当×0.4 · 活当×0.35（赎金+10%）· 黑市×0.3（只收赃物）。破境物另论：筑基丹 1200、结金丹 8000、化婴果 40000 起。</p>
            </>
          )}
        </section>

        {/* ── 右：通用交互动词 ── */}
        <section className="mv-col mv-verbs" aria-label="对当前对象的动词">
          {pErr && <p className="mv-err" role="alert">{pErr}</p>}
          {!packet && !pErr && <p className="mv-dim">正在看她身上的线索…</p>}
          {packet?.ok && (
            <>
              <div className="mv-stage">
                <div className="mv-stage-top"><b>{packet.stageName}</b><span>第 {packet.stage} 档 · 随来往渐进</span><em>{packet.target.relation || packet.relationLabel || "相识未深"}</em></div>
                <p className="mv-dim">{packet.stageDesc}</p>
                {Array.isArray(packet.stageWhy) && packet.stageWhy.length > 0 && <p className="mv-dim">为什么是这一档：{packet.stageWhy.join("；")}</p>}
                <p className="mv-tell">👁 {packet.target.tell}</p>
                <p className="mv-dim">她对你的信任 {packet.target.trust} · 修为粗分 {packet.target.power} · {packet.isPrivate ? "此刻与你独处" : "此刻在人前"}</p>
              </div>
              {packet.menu.groups.map((g) => (
                <div key={g.name} className="mv-group">
                  <h5>{g.name}</h5>
                  <div className="mv-btns">
                    {g.verbs.map((v) => (
                      <button key={v.id} type="button" className={`mv-verb ${v.enabled ? "" : "is-grey"} ${v.fresh ? "is-fresh" : ""}`} disabled={!v.enabled || !!busy} title={v.enabled ? v.hint : (v.reason || v.hint)} onClick={() => void act(v)}>
                        {v.label}{v.fresh && <i>新</i>}{!v.enabled && <small>{v.reason}</small>}
                        {v.needsItem && v.enabled && <small>带「{giftPick || packet.giftItems[0] || "行囊里的东西"}」</small>}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {packet.giftItems.length > 0 && (
                <label className="mv-gift">要送的东西
                  <select value={giftPick} onChange={(e) => setGiftPick(e.target.value)}>
                    {packet.giftItems.map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                </label>
              )}
              {outcome && (
                <div className={`mv-outcome mv-st-${outcome.status}`} role="status">
                  <b>{STATUS_LABEL[outcome.status] || outcome.status}</b>
                  <p>{outcome.line}</p>
                  <span className="mv-dim">
                    信任 {outcome.trustDelta >= 0 ? "+" : ""}{outcome.trustDelta}{outcome.fearDelta ? ` · 畏惧 +${outcome.fearDelta}` : ""}{outcome.moneyDelta ? ` · 得 ${outcome.moneyDelta} 灵石` : ""}{outcome.itemMoved ? ` · 涉及「${outcome.itemMoved}」` : ""}
                  </span>
                  {outcome.intent && onIntent && (
                    <button type="button" className="mv-primary mv-intent" onClick={() => { onIntent(outcome.intent as string); onClose(); }}>把这一步交给故事演下去</button>
                  )}
                </div>
              )}
              {packet.recentFacts.length > 0 && <p className="mv-dim mv-facts">世界记住的：{packet.recentFacts.join("；")}</p>}
            </>
          )}
        </section>
      </div>
    </div>,
    document.body
  );
}
