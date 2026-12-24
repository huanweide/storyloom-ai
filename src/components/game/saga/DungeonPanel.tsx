"use client";

/**
 * DungeonPanel —— 暗牢（v3.82.0 · P0 · C7）
 * 从行商街巷尾那扇不挂牌的窄门进入。只读 /api/game/world/dungeon；动作全部由服务端先结算，再取一句反应回来。
 * 不在这里算数值、不本地乐观改状态：显示的四轴/越界/风声都来自服务端最新的真账。
 */
import { useCallback, useEffect, useState } from "react";

interface Axes { affection: number; trust: number; desire: number; fear: number }
interface Search { level: "quiet" | "asking" | "searching" | "closing"; label: string; note: string; searching: boolean; by: string[] }
interface Prisoner {
  name: string; disposition: "defiant" | "submissive" | "broken" | "numb" | "dead"; dispositionLabel: string;
  binding: "none" | "bound"; pressure: number; search: Search; affiliations: string[]; axes: Axes;
  intakeRound: number; intakeAt: string; lastAt?: string; lastAct?: string; lastLine?: string;
  upkeep: { food: number; coins: number };
}
interface Faction { name: string; hostility: number; hostile: boolean }
interface Attitude {
  enforcementAttention: number; fearSpread: number; level: "calm" | "noticed" | "watched" | "hunted" | "closing_in"; levelLabel: string;
  signals: string[]; encounter: string; encounterHint: string; factions: Faction[];
}
type RaidTier = "scouts" | "trackers" | "enforcers" | "manhunt";
interface RaidInfo { tier: RaidTier; label: string; title: string; warning: string; arrival: string; effectHint: string; fineCap: number; pressureBonus: number; rescue: "none" | "one" | "all" }
interface Enforcement { highestTier: "none" | RaidTier; pending?: { tier: RaidTier; announcedRound: number; arrivesRound: number }; history: Array<{ id: string; tier: RaidTier; arrivedRound: number; title: string; lines: string[]; effects: { coinsTaken: number; currency: string; rescued: string[]; pressureRaised: string[] } }> }
interface UpkeepState { records: Array<{ name: string; missStreak: number; lastRound: number; lastOutcome: "fed" | "missing" | "escaped"; lastLine: string }>; ledger: Array<{ name: string; round: number; outcome: "fed" | "missing" | "escaped"; line: string }> }
interface Wallet { amount: number; currency: string }
interface DungeonData { round: number; prisoners: Prisoner[]; attitude: Attitude; actions: ActionDef[]; enforcement: Enforcement; raidInfo: Partial<Record<RaidTier, RaidInfo>>; upkeep: UpkeepState; wallet: Wallet }
interface ActionDef { id: string; label: string; glyph: string; hint: string; danger: boolean; confirm: boolean }
interface Reply {
  ok: boolean; error?: string; round?: number; prisoners?: Prisoner[]; attitude?: Attitude; actions?: ActionDef[];
  reply?: string; note?: string; deltaWords?: string[]; name?: string; action?: string; incident?: { label?: string } | null;
  released?: boolean; dead?: boolean;
  enforcement?: Enforcement; raidInfo?: Partial<Record<RaidTier, RaidInfo>>; upkeep?: UpkeepState; wallet?: Wallet;
}

const AXES: Array<{ key: keyof Axes; label: string }> = [
  { key: "fear", label: "恐惧" },
  { key: "affection", label: "情分" },
  { key: "trust", label: "信任" },
  { key: "desire", label: "欲望" },
];

function clampPct(v: number): number {
  const n = Number(v) || 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function DungeonPanel({ sessionId, meName, onClose }: { sessionId: string; meName?: string; onClose: () => void }) {
  const [data, setData] = useState<DungeonData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [result, setResult] = useState<Reply | null>(null);
  const [talkFor, setTalkFor] = useState<string | null>(null);
  const [talkText, setTalkText] = useState("");
  const [confirmKill, setConfirmKill] = useState<string | null>(null);

  useEffect(() => {
    document.body.classList.add("dg-panel-open");
    return () => { document.body.classList.remove("dg-panel-open"); };
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setLoadErr("");
    try {
      const r = await fetch(`/api/game/world/dungeon?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const j = (await r.json()) as Reply;
      if (!r.ok || !j.ok || !Array.isArray(j.prisoners) || !j.attitude || !Array.isArray(j.actions)) {
        setLoadErr(j.error || "暗牢的门推不开——稍后再来。");
        return;
      }
      setData({
        round: Number(j.round) || 0, prisoners: j.prisoners, attitude: j.attitude, actions: j.actions,
        enforcement: j.enforcement || { highestTier: "none", history: [] },
        raidInfo: j.raidInfo || {}, upkeep: j.upkeep || { records: [], ledger: [] },
        wallet: j.wallet || { amount: 0, currency: "灵石" },
      });
    } catch { setLoadErr("连不上暗牢——看看网络，或是稍后再来。"); }
    finally { setLoading(false); }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);

  async function run(p: Prisoner, act: ActionDef) {
    if (busy) return;
    if (act.id === "kill" && confirmKill !== p.name) return;
    if (act.id === "dual" && p.binding !== "bound") { setErr("她还没被制住——先把人绑稳，才轮得到这一步。"); return; }
    setBusy(`${p.name}:${act.id}`); setErr(""); setResult(null);
    try {
      const r = await fetch("/api/game/world/dungeon", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, with: p.name, action: act.id, ...(act.id === "talk" ? { text: talkText } : {}), ...(act.confirm && confirmKill === p.name ? { confirm: true } : {}) }),
      });
      const j = (await r.json()) as Reply;
      if (!r.ok || !j.ok) { setErr(j.error || "这一步没有走通。"); return; }
      setResult({ ...j, name: p.name });
      setData((prev) => prev ? {
        ...prev, round: typeof j.round === "number" ? j.round : prev.round,
        prisoners: Array.isArray(j.prisoners) ? j.prisoners : prev.prisoners, attitude: j.attitude || prev.attitude,
        enforcement: j.enforcement || prev.enforcement, raidInfo: j.raidInfo || prev.raidInfo,
        upkeep: j.upkeep || prev.upkeep, wallet: j.wallet || prev.wallet,
      } : prev);
      setTalkFor(null); setTalkText(""); setConfirmKill(null);
    } catch { setErr("暗牢那头没有回应，再试一次。"); }
    finally { setBusy(""); }
  }

  const acts = data?.actions || [];
  const actionLabel = (id?: string) => acts.find((a) => a.id === id)?.label || (id === "talk" ? "谈话" : id === "release" ? "放走" : id === "kill" ? "杀死" : "");
  const att = data?.attitude;
  const enemyCount = att?.factions.filter((f) => f.hostile).length || 0;
  const pending = data?.enforcement.pending;
  const pendingInfo = pending ? data?.raidInfo[pending.tier] : undefined;
  const raidHistory = (data?.enforcement.history || []).slice(-3).reverse();
  const escapedLogs = (data?.upkeep.ledger || []).filter((e) => e.outcome === "escaped").slice(-3).reverse();
  const currency = data?.wallet.currency || "灵石";

  return (
    <div className="dg-panel" role="dialog" aria-modal="true" aria-label="暗牢">
      <div className="dg-shell">
        <header className="dg-top">
          <div className="dg-title-wrap">
            <span className="dg-eyebrow">行商街 · 巷尾暗门</span>
            <h2 className="dg-title">暗牢 <small>{data ? `第 ${data.round} 轮` : "推门中"}</small></h2>
          </div>
          <div className="dg-top-right">
            {data && <span className="dg-wallet" title="暗牢看守开销、罚没与抄家都从这只钱囊进出">钱囊 · {data.wallet.amount} {currency}</span>}
            {meName && <span className="dg-warden">掌钥 · {meName}</span>}
            <button type="button" className="dg-close" onClick={onClose} disabled={!!busy} aria-label="离开暗牢回到行商街">回到长街 ✕</button>
          </div>
        </header>
        {/* v3.84.0：石阶尽头的地牢氛围图——只做门后第一眼的底景，不挡正文、不接动作 */}
        <div className="dg-hero" aria-hidden="true" />
        <div className="dg-scroll custom-scrollbar">
          <p className="dg-oath">这里没有招牌，也没有人会应声。<span>做过的，都会留下。</span></p>

          {loading && !data && <div className="dg-loading" role="status"><span aria-hidden="true" />门后没有灯，只有很轻的呼吸声…</div>}
          {!loading && loadErr && !data && (
            <div className="dg-load-err" role="alert"><p>{loadErr}</p><button type="button" onClick={() => void load()}>再推一次门</button></div>
          )}

          {data && att && (
            <>
              <section className="dg-world" aria-label="外界反应">
                <div className="dg-world-head">
                  <span className="dg-world-k">城里的风声</span>
                  <b className="dg-level" data-level={att.level}>{att.levelLabel}</b>
                  <span className="dg-world-enc">{enemyCount > 0 ? `${enemyCount} 股势力已起敌意` : att.signals.length ? "暗处已有人留意" : "暂时无人察觉"}</span>
                </div>
                <div className="dg-meters">
                  <div className="dg-meter" data-meter="attention">
                    <span className="dg-meter-k">执法关注</span>
                    <div className="dg-meter-track"><i style={{ width: `${clampPct(att.enforcementAttention)}%` }} /></div>
                    <em>{clampPct(att.enforcementAttention)}</em>
                  </div>
                  <div className="dg-meter" data-meter="fear">
                    <span className="dg-meter-k">恐惧传播</span>
                    <div className="dg-meter-track"><i style={{ width: `${clampPct(att.fearSpread)}%` }} /></div>
                    <em>{clampPct(att.fearSpread)}</em>
                  </div>
                </div>
                {att.factions.length > 0 && (
                  <div className="dg-factions" aria-label="势力敌意">
                    {att.factions.map((f) => (
                      <div key={f.name} className={`dg-faction${f.hostile ? " is-hostile" : ""}`} title={`${f.name} · 敌意 ${clampPct(f.hostility)}/100`}>
                        <span>{f.name}</span>
                        <div className="dg-faction-track"><i style={{ width: `${clampPct(f.hostility)}%` }} /></div>
                        <small>{f.hostile ? "已起敌意" : "尚在留意"} {clampPct(f.hostility)}</small>
                      </div>
                    ))}
                  </div>
                )}
                {att.signals.length > 0 && (
                  <ul className="dg-signals" aria-label="近来的异样">
                    {att.signals.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                )}
                <p className="dg-encounter">{att.encounterHint}</p>
              </section>


              {(pending || raidHistory.length > 0 || escapedLogs.length > 0) && (
                <section className="dg-enforcement" aria-label="追查与结算">
                  <h3>追查与本轮结算</h3>
                  {pending && (
                    <div className="dg-raid-alert" role="status">
                      <div className="dg-raid-head"><span>已排定 · 下一轮必到</span><b>{pendingInfo?.label || pending.tier} · 第 {pending.arrivesRound} 轮主回合</b></div>
                      <p>{pendingInfo?.warning}</p>
                      <small>到来时会真实结算：{pendingInfo?.effectHint || "按越界档位由规则层结算。"} 你仍可在主回合前放人、处置财物或补齐看守所需。</small>
                    </div>
                  )}
                  {raidHistory.length > 0 && (
                    <ul className="dg-raid-history" aria-label="已经发生的来袭">
                      {raidHistory.map((h) => (
                        <li key={h.id}>
                          <strong>已发生 · 第 {h.arrivedRound} 轮 · {h.title}</strong>
                          {h.lines.map((line, i) => <p key={i}>{line}</p>)}
                          {(h.effects.coinsTaken > 0 || h.effects.rescued.length > 0) && (
                            <small>实际结果：{h.effects.coinsTaken > 0 ? `罚没 ${h.effects.coinsTaken} ${h.effects.currency}` : ""}{h.effects.coinsTaken > 0 && h.effects.rescued.length > 0 ? "；" : ""}{h.effects.rescued.length > 0 ? `被救走 ${h.effects.rescued.join("、")}` : ""}</small>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {escapedLogs.length > 0 && (
                    <ul className="dg-escaped-log" aria-label="因缺供逃走">
                      {escapedLogs.map((e, i) => <li key={i}>{e.line}</li>)}
                    </ul>
                  )}
                </section>
              )}
              <div className="dg-alerts">
                {err && <p className="dg-err" role="alert">{err}</p>}
                {result?.ok && (
                  <section className="dg-result" role="status" aria-live="polite" data-result="1">
                    <header><span>{result.name} · {actionLabel(result.action)}</span>{result.dead ? <b data-flag="dead">已下手</b> : result.released ? <b data-flag="released">重获自由</b> : null}</header>
                    <p className="dg-result-say">{result.reply}</p>
                    {result.note && result.note !== result.reply && <p className="dg-result-note">{result.note}</p>}
                    <div className="dg-result-foot">
                      {(result.deltaWords || []).map((w, i) => <span key={i} className="dg-delta">{w}</span>)}
                      {result.incident?.label && <span className="dg-mark">越界已记 · {result.incident.label}</span>}
                    </div>
                  </section>
                )}
              </div>

              <div className="dg-list-head"><h3>在押的人</h3><span>{data.prisoners.length} 人</span></div>
              {data.prisoners.length === 0 ? (
                <div className="dg-empty">
                  <span className="dg-empty-mark" aria-hidden="true">空</span>
                  <h4>暗牢里还空着</h4>
                  <p>被囚禁的人才会出现在这里。先去外面结下因果，再回来推开这扇门。</p>
                </div>
              ) : (
                <div className="dg-cards">
                  {data.prisoners.map((p) => {
                    const working = busy.endsWith(`:${p.name}`) || busy.startsWith(`${p.name}:`);
                    const talking = talkFor === p.name;
                    const ration = data.upkeep.records.find((x) => x.name === p.name);
                    return (
                      <article key={p.name} className="dg-card" data-prisoner={p.name} data-disposition={p.disposition} data-binding={p.binding}>
                        <header className="dg-card-head">
                          <div className="dg-who"><span className="dg-seal" aria-hidden="true">囚</span><h4>{p.name}</h4></div>
                          <div className="dg-badges">
                            <span className="dg-status" data-status={p.disposition}>{p.dispositionLabel}</span>
                            <span className={`dg-bound${p.binding === "bound" ? " is-on" : ""}`}>{p.binding === "bound" ? "绳缚 · 已制住" : "尚未受缚"}</span>
                          </div>
                        </header>
                        <p className="dg-intake">第 {p.intakeRound} 轮被关进来{p.lastAct ? ` · 上次处置：${actionLabel(p.lastAct)}` : ""}</p>

                        <div className="dg-axes" aria-label="四轴">
                          {AXES.map((a) => {
                            const v = clampPct(p.axes[a.key]);
                            return (
                              <div key={a.key} className={`dg-axis dg-axis-${a.key}`}>
                                <span>{a.label}</span>
                                <div className="dg-axis-track"><i style={{ width: `${v}%` }} /></div>
                                <b>{v}</b>
                              </div>
                            );
                          })}
                        </div>

                        <div className="dg-search" data-level={p.search.level}>
                          <div className="dg-search-line"><span>搜索钟</span><b>{p.search.label}</b><em>搜寻压力 {clampPct(p.pressure)}</em></div>
                          <div className="dg-search-track"><i style={{ width: `${clampPct(p.pressure)}%` }} /></div>
                          <p>{p.search.note}</p>
                        </div>

                        {p.lastLine && (
                          <blockquote className="dg-last"><span>{p.lastAt ? `牢中留声 · ${new Date(p.lastAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}` : "牢中留声"}</span><p>{p.lastLine}</p></blockquote>
                        )}

                        <div className="dg-upkeep">
                          <p>看守开销：每完整主回合 {p.upkeep.food} 份口粮 + {p.upkeep.coins} {currency} <small>（主回合到来时从你的口粮与钱囊真实扣除；钱或粮缺一样就整笔不扣、记一次缺供，连续两次缺供她会逃走）</small></p>
                          {ration && (
                            <p className={`dg-upkeep-state is-${ration.lastOutcome}`} data-outcome={ration.lastOutcome}>
                              上次结算 · 第 {ration.lastRound} 轮：{ration.lastOutcome === "fed" ? "已供养（口粮与主币均已扣除）" : ration.lastOutcome === "missing" ? `已缺供 ${ration.missStreak} 次（本轮未扣任何物资）· 再缺一轮她会趁看守松懈逃走` : "已逃走"}
                            </p>
                          )}
                        </div>

                        <div className="dg-actions" role="group" aria-label={`如何处置${p.name}`}>
                          {acts.map((a) => {
                            const blocked = !!busy || (a.id === "bind" && p.binding === "bound") || (a.id === "dual" && p.binding !== "bound");
                            const running = busy === `${p.name}:${a.id}`;
                            return (
                              <button
                                key={a.id} type="button" data-act={a.id}
                                className={`dg-act${a.danger ? " is-danger" : ""}${a.id === "talk" && talking ? " is-on" : ""}${a.id === "kill" && confirmKill === p.name ? " is-waiting" : ""}`}
                                disabled={blocked} title={a.hint} aria-label={`${a.label} · ${p.name}`}
                                onClick={() => {
                                  if (a.id === "talk") { setTalkFor(talking ? null : p.name); setTalkText(""); setConfirmKill(null); }
                                  else if (a.confirm) { setConfirmKill(confirmKill === p.name ? null : p.name); }
                                  else void run(p, a);
                                }}
                              >
                                <i aria-hidden="true">{a.glyph}</i><span>{running ? "落定中…" : a.label}</span>
                              </button>
                            );
                          })}
                        </div>
                        {p.binding !== "bound" && <p className="dg-tip">「强制双修」要先「绑起来」——没制住她，她不会让你得逞。</p>}
                        {talking && (
                          <div className="dg-talk">
                            <label htmlFor={`dg-talk-${p.name}`}>对{p.name}说</label>
                            <textarea id={`dg-talk-${p.name}`} value={talkText} maxLength={200} rows={2} placeholder="软话也罢，逼问也罢——她都会记着。" onChange={(e) => setTalkText(e.target.value)} disabled={!!busy} />
                            <div className="dg-talk-foot"><small>{talkText.length}/200</small><button type="button" disabled={!!busy} onClick={() => { const a = acts.find((x) => x.id === "talk"); if (a) void run(p, a); }}>{working ? "她听着…" : "开口"}</button></div>
                          </div>
                        )}
                        {confirmKill === p.name && (
                          <div className="dg-confirm" role="alertdialog" aria-label={`确认杀死${p.name}`}>
                            <p><b>这一步没有回头路。</b>{p.name}会死，之后关系停在最后一刻；死讯会带着这段因果传开。</p>
                            <div><button type="button" disabled={!!busy} onClick={() => { const a = acts.find((x) => x.id === "kill"); if (a) void run(p, a); }}>{working ? "刀已落下…" : `确认杀死 ${p.name}`}</button><button type="button" disabled={!!busy} onClick={() => setConfirmKill(null)}>收手</button></div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
