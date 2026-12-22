"use client";
/**
 * 市道 × 通用交互（v3.64.0 · 贴在角色卡旁的内嵌小面板）
 * - 不再用全屏浮层：直接渲染在互动抽屉的角色卡下方，宽度跟着抽屉走（与其他区块同宽），不留空白。
 * - 顶层只有几枚分类：交流 / 来往 / 恶意 / 离开。点「恶意」才展开偷窃、威胁、羁留、侵犯；
 *   点「来往」才展开赠予、触碰、邀请。所有门路都在，只是不一次性摊在明面上。
 * - 不向玩家展示档位说明、理由、记忆列表或任何交给模型的内部稿；只给看得见的市道摘要和一句自然的结果。
 */
import { useCallback, useEffect, useMemo, useState } from "react";

type Props = {
  sessionId: string;
  targetName: string;
  onClose?: () => void;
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
  target: { id: string; name: string; power: number; trust: number; money: number; tell: string; relation?: string; present?: boolean };
  menu: { groups: Array<{ name: string; verbs: VerbOpt[] }>; greyCount: number };
  outcome?: { verb: string; status: string; line: string; intent?: string; trustDelta: number; fearDelta: number; moneyDelta: number; itemMoved?: string };
};

const STATUS_LABEL: Record<string, string> = { done: "成了", refused: "没成", caught: "被识破", opened: "已顺势", continued: "说上了" };

/** 顶层分类固定都在；后端还没吐出来的恶意项，用本地占位灰显，点开「恶意」才看得到。 */
const CAT_ORDER = ["交流", "行动", "极端"] as const;
const CAT_LABEL: Record<string, string> = { "交流": "交流", "行动": "来往", "极端": "恶意" };
const VERB_LABEL: Record<string, string> = { crossline: "侵犯" };
const FALLBACK_EXTREME: VerbOpt[] = [
  { id: "steal", label: "偷窃", group: "极端", enabled: false, reason: "时机未到", hint: "" },
  { id: "threaten", label: "威胁", group: "极端", enabled: false, reason: "时机未到", hint: "" },
  { id: "detain", label: "羁留", group: "极端", enabled: false, reason: "时机未到", hint: "" },
  { id: "crossline", label: "侵犯", group: "极端", enabled: false, reason: "时机未到", hint: "" },
];

export function MarketVerbPanel({ sessionId, targetName, onIntent }: Props) {
  const [view, setView] = useState<MarketView | null>(null);
  const [mErr, setMErr] = useState("");
  const [presetPick, setPresetPick] = useState("normal");
  const [starting, setStarting] = useState(false);
  const [packet, setPacket] = useState<Packet | null>(null);
  const [pErr, setPErr] = useState("");
  const [busy, setBusy] = useState("");
  const [giftPick, setGiftPick] = useState("");
  const [showNotice, setShowNotice] = useState(false);
  const [openCat, setOpenCat] = useState<string>("交流");
  const [showMarket, setShowMarket] = useState(false);

  const loadMarket = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/market?sessionId=${encodeURIComponent(sessionId)}`).then((x) => x.json());
      if (r?.ok) { setView(r.view); setMErr(""); } else setMErr(String(r?.error || "市道没取到"));
    } catch { setMErr("市道没取到——稍后再看"); }
  }, [sessionId]);

  const loadVerbs = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/verbs?sessionId=${encodeURIComponent(sessionId)}&target=${encodeURIComponent(targetName)}`).then((x) => x.json());
      if (r?.ok) { setPacket(r); setPErr(""); if (r.giftItems?.length && !giftPick) setGiftPick(r.giftItems[0]); } else setPErr(String(r?.error || "这一步没取到"));
    } catch { setPErr("这一步没取到——稍后再试"); }
  }, [sessionId, targetName, giftPick]);

  useEffect(() => {
    setPacket(null); setOpenCat("交流"); setShowMarket(false); setGiftPick("");
    void loadMarket(); void loadVerbs(); /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [sessionId, targetName]);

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

  const groups = packet?.ok ? packet.menu.groups : [];
  const groupOf = useCallback((name: string) => groups.find((g) => g.name === name), [groups]);
  const verbsFor = useCallback((name: string): VerbOpt[] => {
    const g = groupOf(name);
    if (g) return g.verbs;
    if (name === "极端") return FALLBACK_EXTREME;
    return [];
  }, [groupOf]);
  const leaveVerb: VerbOpt = useMemo(
    () => groupOf("离开")?.verbs.find((v) => v.id === "leave") || { id: "leave", label: "离开", group: "离开", enabled: true, hint: "" },
    [groupOf],
  );

  const outcome = packet?.outcome;
  const relation = packet?.target?.relation || packet?.relationLabel || "";
  const activeVerbs = openCat ? verbsFor(openCat) : [];
  const hasGiftInOpen = openCat === "行动" && activeVerbs.some((v) => v.id === "gift");

  return (
    <section className="mv-panel mv-inline mvi" aria-label={`与${targetName}的来往`}>
      <div className="mvi-top">
        <div className="mvi-who">
          <b>{targetName}</b>
          {relation && relation !== "未识" && <span className="mvi-rel">{relation}</span>}
        </div>
        <button
          type="button"
          className={`mvi-marketbtn${showMarket ? " is-on" : ""}`}
          aria-expanded={showMarket}
          onClick={() => setShowMarket((s) => !s)}
        >
          {view?.started ? `坊市 ×${view.H.toFixed(2)} · ${view.wallet} 灵石` : "坊市"}
        </button>
      </div>

      {mErr && <p className="mvi-err" role="alert">{mErr}</p>}

      {showMarket && (
        <div className="mvi-market">
          {!view && !mErr && <p className="mvi-dim">正在翻坊市的牌价册…</p>}
          {view && !view.started && (
            <div className="mvi-open">
              <h3>开市：今年是什么年景？</h3>
              <p className="mvi-dim">选定即定下这一年的基调；此后行情随世道起落。</p>
              <div className="mvi-presets">
                {view.presets.map((p) => (
                  <button key={p.id} type="button" className={`mvi-preset${presetPick === p.id ? " is-on" : ""}`} aria-pressed={presetPick === p.id} onClick={() => setPresetPick(p.id)}>
                    <b>{p.label}</b>
                    <span>行情 ×{p.H.toFixed(2)}</span>
                  </button>
                ))}
              </div>
              <div className="mvi-tools">
                <button type="button" className="mvi-primary" disabled={starting} onClick={() => void startMarket()}>{starting ? "正在开市…" : "就这样开市"}</button>
                <button type="button" className="mvi-ghost" onClick={() => setShowNotice((s) => !s)}>{showNotice ? "收起告示" : "看告示"}</button>
              </div>
              {showNotice && <ul className="mvi-notice">{view.notice.map((l, i) => <li key={i}>{l}</li>)}</ul>}
            </div>
          )}
          {view && view.started && (
            <>
              <div className="mvi-stats">
                <div><span>今日行情</span><b>×{view.H.toFixed(2)}</b></div>
                <div><span>钱囊</span><b>{view.wallet}</b></div>
                <div><span>工钱</span><b>×{view.wageIndex.toFixed(2)}</b></div>
                <div><span>成色</span><b>{view.qualityHint}</b></div>
              </div>
              {view.bulletin.length > 0 && (
                <div className="mvi-bulletin" role="status">
                  {view.bulletin.map((b, i) => <p key={i}>{b}</p>)}
                </div>
              )}
              <div className="mvi-tools">
                <button type="button" className="mvi-ghost" disabled={busy === "tick"} onClick={() => void tickMarket()}>{busy === "tick" ? "盘点中…" : "盘点市面"}</button>
                <button type="button" className="mvi-ghost" onClick={() => setShowNotice((s) => !s)}>{showNotice ? "收起告示" : "看告示"}</button>
                <span className="mvi-dim">第 {view.lastTickDay} 日盘过；每旬一变</span>
              </div>
              {showNotice && <ul className="mvi-notice">{view.notice.map((l, i) => <li key={i}>{l}</li>)}</ul>}
              <details className="mvi-more">
                <summary>工钱与价梯</summary>
                <div className="mvi-wages">
                  {view.wages.map((w) => (
                    <div key={w.id} className="mvi-wage"><span>{w.label}</span><b>月 {w.monthly}</b><em>日 {w.daily}</em></div>
                  ))}
                </div>
                <div className="mvi-table-wrap">
                  <table className="mvi-table">
                    <thead><tr><th>类别</th><th>凡品</th><th>下品</th><th>中品</th><th>上品</th><th>极品</th><th>仙品</th></tr></thead>
                    <tbody>
                      {view.ladder.map((row) => (
                        <tr key={row.category}><td>{row.category}/{row.unit}</td>{row.cells.map((c, i) => <td key={i}>{c}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
        </div>
      )}

      {pErr && <p className="mvi-err" role="alert">{pErr}</p>}
      {!packet && !pErr && <p className="mvi-dim">……</p>}
      {packet?.ok && (
        <>
          <div className="mvi-catbar" role="tablist" aria-label="来往方式">
            {CAT_ORDER.map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={openCat === c}
                aria-expanded={openCat === c}
                className={`mvi-cat${c === "极端" ? " mvi-cat-dread" : ""}${openCat === c ? " is-on" : ""}`}
                onClick={() => setOpenCat((v) => (v === c ? "" : c))}
              >
                {CAT_LABEL[c]}
              </button>
            ))}
            <button type="button" className="mvi-leave" disabled={!!busy} onClick={() => void act(leaveVerb)}>
              {busy === "leave" ? "……" : "离开"}
            </button>
          </div>

          {openCat && (
            <div className="mvi-drawer" role="tabpanel">
              {hasGiftInOpen && packet.giftItems.length > 0 && (
                <label className="mvi-gift">
                  <span>带上</span>
                  <select aria-label="要送的东西" value={giftPick} onChange={(e) => setGiftPick(e.target.value)}>
                    {packet.giftItems.map((g, i) => <option key={`${g}-${i}`} value={g}>{g}</option>)}
                  </select>
                </label>
              )}
              <div className="mvi-chips">
                {activeVerbs.map((v) => {
                  const lab = VERB_LABEL[v.id] || v.label;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      className={`mvi-chip${v.id === "crossline" ? " mvi-chip-dread" : ""}${v.enabled ? "" : " is-grey"}${v.fresh ? " is-fresh" : ""}`}
                      disabled={!v.enabled || !!busy}
                      title={v.enabled ? v.hint : (v.reason || v.hint)}
                      onClick={() => void act(v)}
                    >
                      <span>{v.enabled && busy === v.id ? "……" : lab}</span>
                      {!v.enabled && v.reason && v.reason !== "时机未到" && <small>{v.reason}</small>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {outcome && (
            <div className={`mvi-outcome mvi-st-${outcome.status}`} role="status">
              <b>{STATUS_LABEL[outcome.status] || outcome.status}</b>
              <p>{outcome.line}</p>
              {(outcome.moneyDelta !== 0 || outcome.itemMoved) && (
                <span className="mvi-delta">
                  {outcome.moneyDelta ? `${outcome.moneyDelta > 0 ? "得" : "失"} ${Math.abs(outcome.moneyDelta)} 灵石` : ""}
                  {outcome.moneyDelta && outcome.itemMoved ? " · " : ""}
                  {outcome.itemMoved ? `经手「${outcome.itemMoved}」` : ""}
                </span>
              )}
              {outcome.intent && onIntent && (
                <button type="button" className="mvi-go" onClick={() => { onIntent(outcome.intent as string); }}>顺着这一步往下</button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
