"use client";
/**
 * 任务区（v3.67.0）· 悬赏与短工
 *
 * 玩法：点「去打工 / 接悬赏」→ 和对接人当面谈（问价、问底细、还价，全是后端 LLM 瞬时回话）
 *      → 「就按这个价接下」→ 这桩事进了「手上的事」→「开始行动」把意图交给主叙事，正文从此知道你做这件事
 *      → 办完点「已办完 · 交差」，酬劳入钱囊，活计进了正文记忆。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { RoleCardIndex, RoleCardPortrait, roleCardToSheetData, type RoleCardData } from "./RoleCard";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";

type Props = {
  sessionId: string | null;
  sagaId?: string;
  initialTaskId?: string | null;
  onClose?: () => void;
  onAct?: (text: string) => void;
};

type OfferInfo = { key: string; label: string; known: boolean; text: string };
type OfferView = {
  id: string; kind: "work" | "bounty"; title: string; giver: string; giverTitle: string; location: string;
  summary: string; basePay: number; info: OfferInfo[]; state: "open" | "negotiating" | "accepted" | "active" | "done";
  currentPay?: number; taskId?: string;
};
type NegView = { currentPay: number; revealed: string[]; messages: Array<{ role: "player" | "contact"; text: string }>; lastMood?: string };
type ContactView = {
  name: string; title?: string; gender?: string; location?: string;
  temperament?: string; appearance?: string; speech?: string; cares?: string; background?: string; attitude?: string; tip?: string;
  hasAvatar?: boolean;
};
type TaskView = {
  id: string; offerId: string; kind: "work" | "bounty"; title: string; giver: string; location: string; summary: string;
  pay: number; currency: string; details: string[]; stage: "accepted" | "active" | "done";
  acceptedRound: number; startedRound?: number; completedRound?: number;
};
type View = {
  ok: boolean; day: number; wallet: { currency: string; amount: number };
  sagaId?: string; contacts?: Record<string, ContactView>;
  offers: OfferView[]; negotiations: Record<string, NegView>; active: TaskView[]; history: TaskView[];
  refreshLeft?: number; refreshMax?: number;
};

export function TaskPanel({ sessionId, sagaId, initialTaskId, onClose, onAct }: Props) {
  const [view, setView] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [openId, setOpenId] = useState<string>("");
  const [draft, setDraft] = useState("");
  const autoRef = useRef(false);

  const load = useCallback(async () => {
    if (!sessionId) { setErr("找不到这个会话"); return; }
    try {
      const r = await fetch(`/api/game/world/tasks?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" }).then((x) => x.json());
      if (r?.ok) { setView(r); setErr(""); } else setErr(String(r?.error || "任务区还没开张"));
    } catch { setErr("任务区没回话——稍后再看"); }
  }, [sessionId]);

  useEffect(() => { setView(null); setErr(""); setNotice(""); setOpenId(""); autoRef.current = false; void load(); }, [load]);

  async function post(action: string, taskId: string, extra: Record<string, unknown> = {}) {
    if (!sessionId) { setErr("找不到这个会话"); return null; }
    const key = `${action}:${taskId}`;
    setBusy(key); setErr("");
    try {
      const r = await fetch("/api/game/world/tasks", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, action, taskId, ...extra }),
      }).then((x) => x.json());
      if (r?.ok) {
        if (r.view) setView(r.view);
        return r;
      }
      setErr(String(r?.error || "这一步没走通"));
      return null;
    } catch { setErr("这一步没走通——再试一次"); return null; } finally { setBusy(""); }
  }

  async function approach(o: OfferView) {
    setNotice("");
    setOpenId(o.id);
    if (o.state !== "open" && o.state !== "negotiating") return;
    if (view?.negotiations[o.id]) return;
    const r = await post("approach", o.id);
    if (r?.ok) setDraft("");
  }

  async function talk(o: OfferView) {
    const message = draft.trim();
    if (!message || busy) return;
    const r = await post("talk", o.id, { message });
    if (r?.ok) setDraft("");
  }

  async function accept(o: OfferView) {
    const r = await post("accept", o.id);
    if (r?.ok && r.task) {
      setNotice(`和${r.task.giver}谈妥了：按 ${r.task.pay} ${r.task.currency} 接下这桩${r.task.kind === "bounty" ? "悬赏" : "短工"}，已记入约定与心事。`);
      setOpenId("");
      notifyLedgerChanged("tasks");
    }
  }

  async function refreshOffers() {
    if (busy || !sessionId) return;
    setNotice("");
    const r = await post("refresh", "board");
    if (r?.ok) {
      setNotice(String(r.msg || "已刷新告示。"));
      setOpenId("");
    }
  }

  async function start(task: TaskView) {
    const r = await post("start", task.id);
    if (r?.ok) {
      if (typeof r.intent === "string" && onAct) { onClose?.(); onAct(r.intent); }
      else if (typeof r.intent === "string") setNotice(r.intent);
    }
  }

  async function complete(task: TaskView) {
    const r = await post("complete", task.id);
    if (r?.ok) { setNotice(String(r.msg || "交差了。")); notifyLedgerChanged("tasks"); }
  }

  async function abandon(task: TaskView) {
    const r = await post("abandon", task.id);
    if (r?.ok) { setNotice(String(r.msg || "已弃单。")); notifyLedgerChanged("tasks"); }
  }

  // 从坊市招工短笺点进来：直接去和这桩活的对接人搭上话（只自动触发一次）
  useEffect(() => {
    if (!initialTaskId || !view || autoRef.current) return;
    autoRef.current = true;
    const o = view.offers.find((x) => x.id === initialTaskId || x.taskId === initialTaskId);
    if (!o) return;
    setOpenId(o.id);
    if (o.state === "open" && !view.negotiations[o.id]) void approach(o);
  }, [view, initialTaskId]);

  const opens = view ? view.offers.filter((o) => o.state === "open" || o.state === "negotiating") : [];
  const openOffer = view && openId ? view.offers.find((o) => o.id === openId) || null : null;
  const nego = openOffer && view ? view.negotiations[openOffer.id] || null : null;
  const cur = view?.wallet.currency || "灵石";
  const roleSagaId = sagaId || view?.sagaId || "";

  /** 对接人的角色卡：优先后端发来的小传；没登记的新对接人只显示告示上已有的一项身份与落脚处。 */
  const cardFor = (name: string): RoleCardData => {
    const c = view?.contacts?.[name];
    const o = view?.offers.find((x) => x.giver === name);
    const t = [...(view?.active || []), ...(view?.history || [])].find((x) => x.giver === name);
    const title = c?.title || o?.giverTitle || "对接人";
    const location = c?.location || o?.location || t?.location || "";
    if (c) {
      return {
        name: c.name || name,
        title,
        gender: c.gender,
        location,
        personality: c.temperament,
        appearance: c.appearance,
        speech: c.speech,
        cares: c.cares,
        background: c.background,
        attitude: c.attitude,
        tip: c.tip,
        hasAvatar: c.hasAvatar,
      };
    }
    return { name, title, location, hasAvatar: false };
  };
  const openCard = (name: string) => requestCharacterCard(name, roleCardToSheetData(cardFor(name)));

  return (
    <div className="tk-root" data-testid="task-panel" role="dialog" aria-label="任务区">
      <div className="tk-head">
        <div>
          <p className="tk-kicker">任务区 · 悬赏与短工</p>
          <h3 className="tk-title">今日的活计</h3>
        </div>
        <button
          type="button"
          className="tk-refresh"
          disabled={!!busy || (typeof view?.refreshLeft === "number" && view.refreshLeft <= 0)}
          onClick={() => void refreshOffers()}
          title="每轮限刷新 3 次，换一批委托与行市报酬"
        >
          {busy === "refresh:board"
            ? "刷新中…"
            : `刷新 (${view?.refreshLeft ?? 3}/${view?.refreshMax ?? 3})`}
        </button>
      </div>

      {view && (
        <p className="tk-purse">钱囊 <b>{view.wallet.amount} {view.wallet.currency}</b><span>第 {view.day} 日</span></p>
      )}
      {err && <p className="tk-err" role="alert">{err}</p>}
      {notice && <p className="tk-notice" role="status">{notice}</p>}
      {!view && !err && <p className="tk-dim">正在揭榜……</p>}

      {view && view.active.length > 0 && (
        <section className="tk-sec" aria-label="手上的事">
          <h4>手上的事</h4>
          <div className="tk-tasks">
            {view.active.map((t) => (
              <article key={t.id} className={`tk-task is-${t.stage}`} data-task={t.id}>
                <div className="tk-offer-head">
                  <span className={`tk-kind is-${t.kind}`}>{t.kind === "bounty" ? "悬赏" : "短工"}</span>
                  <b>{t.title}</b>
                  <span className="tk-pay">{t.pay} {t.currency}</span>
                </div>
                <div className="tk-meta tk-meta-card">
                  <span>对接人</span>
                  <RoleCardIndex card={cardFor(t.giver)} sagaId={roleSagaId} size={22} />
                  <span className="tk-loc">{t.location} · {t.stage === "accepted" ? "已接下，尚未动身" : "进行中，正办着"}</span>
                </div>
                {t.details.length > 0 && <p className="tk-detail">{t.details.join("；")}</p>}
                {t.stage === "accepted" && (
                  <button type="button" className="tk-go tk-start" disabled={!!busy} onClick={() => void start(t)}>
                    {busy === `start:${t.id}` ? "动身中……" : "开始行动"}
                  </button>
                )}
                {t.stage === "active" && (
                  <button type="button" className="tk-go tk-done" disabled={!!busy} onClick={() => void complete(t)}>
                    {busy === `complete:${t.id}` ? "交差中……" : "已办完 · 交差"}
                  </button>
                )}
                <button type="button" className="tk-ghost" disabled={!!busy} onClick={() => void abandon(t)}>
                  弃单跑路
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* 正在和对接人说话时先把告示收起来：聊天、底细与「说 / 接下」都在一屏内，不用滚动找按钮 */}
      {!openOffer && (
      <section className="tk-sec" aria-label="任务区告示">
        <h4>告示上的活计</h4>
        {opens.length === 0 ? (
          <p className="tk-dim">告示上的活计都接完了，等下一拨。</p>
        ) : (
          <div className="tk-offers">
            {opens.map((o) => (
              <article key={o.id} className={`tk-offer is-${o.kind}${openId === o.id ? " is-open" : ""}`} data-offer={o.id}>
                <div className="tk-offer-head">
                  <span className={`tk-kind is-${o.kind}`}>{o.kind === "bounty" ? "悬赏" : "短工"}</span>
                  <b>{o.title}</b>
                  <span className="tk-pay">{o.basePay} 起</span>
                </div>
                <div className="tk-meta tk-meta-card">
                  <RoleCardIndex card={cardFor(o.giver)} sagaId={roleSagaId} size={24} />
                  <span className="tk-loc">{o.location}</span>
                </div>
                <p className="tk-sum">{o.summary}</p>
                {o.state === "negotiating" && typeof o.currentPay === "number" && (
                  <p className="tk-flag">正在谈 · 对方现报 {o.currentPay} {cur}</p>
                )}
                <div className="tk-offer-foot">
                  <button type="button" className="tk-go" disabled={!!busy} onClick={() => void approach(o)}>
                    {busy === `approach:${o.id}` ? "……" : o.state === "negotiating" ? "接着谈" : o.kind === "bounty" ? "接悬赏" : "去打工"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      )}

      {openOffer && openOffer.state !== "open" && (
        <p className="tk-dim">「{openOffer.title}」已经在手上——在上面「手上的事」里接着办。</p>
      )}

      {openOffer && (openOffer.state === "open" || openOffer.state === "negotiating") && (
        <section className="tk-nego" aria-label={`与${openOffer.giver}谈${openOffer.title}`}>
          {!nego ? (
            <p className="tk-dim">正在等{openOffer.giver}开口……</p>
          ) : (
            <>
              <div className="tk-nego-head">
                <div className="tk-nego-who">
                  <p className="tk-kicker">正在谈 · {openOffer.location}</p>
                  <RoleCardIndex card={cardFor(openOffer.giver)} sagaId={roleSagaId} size={42} />
                </div>
                <div className="tk-quote">
                  <span>对方开的价</span>
                  <b>{nego.currentPay} {cur}</b>
                </div>
              </div>
              <div className="tk-msgs" role="log" aria-live="polite">
                {nego.messages.map((m, i) => (
                  <div key={i} className={`tk-msg is-${m.role}`}>
                    <span className="tk-who">
                      {m.role === "player" ? "你" : (
                        <button
                          type="button"
                          className="tk-who-btn"
                          onClick={() => openCard(openOffer.giver)}
                          aria-label={`查看${openOffer.giver}的角色卡`}
                          title={`查看${openOffer.giver}的角色卡`}
                        >
                          <RoleCardPortrait name={openOffer.giver} sagaId={roleSagaId} hasAvatar={cardFor(openOffer.giver).hasAvatar} size={18} />
                          <span>{openOffer.giver}</span>
                        </button>
                      )}
                    </span>
                    <p>{m.text}</p>
                  </div>
                ))}
                {busy === `talk:${openOffer.id}` && <p className="tk-thinking">{openOffer.giver}正琢磨着……</p>}
              </div>
              <div className="tk-known">
                <p className="tk-known-h">已经打听到</p>
                {openOffer.info.filter((i) => i.known).length === 0 ? (
                  <p className="tk-dim">还没问出什么。问问他这活计怎么做、有什么讲究。</p>
                ) : (
                  <ul>
                    {openOffer.info.filter((i) => i.known).map((i) => <li key={i.key}><b>{i.label}：</b>{i.text}</li>)}
                  </ul>
                )}
                {openOffer.info.some((i) => !i.known) && (
                  <p className="tk-askhints">可以问问：{openOffer.info.filter((i) => !i.known).map((i) => i.label).join("、")}。</p>
                )}
              </div>
              <div className="tk-asks">
                <button type="button" onClick={() => setDraft("这活计具体要怎么做？有什么讲究？")}>问底细</button>
                <button type="button" onClick={() => setDraft("酬劳能不能再商量商量？")}>还个价</button>
                <button type="button" onClick={() => setDraft("这活计急不急？什么时候动身合适？")}>问时候</button>
              </div>
              <div className="tk-compose">
                <textarea
                  className="tk-input"
                  aria-label="对对接人说什么"
                  placeholder={`对${openOffer.giver}说：问价、问底细、还价都行`}
                  value={draft}
                  maxLength={200}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void talk(openOffer); } }}
                />
                <div className="tk-acts">
                  <button type="button" className="tk-say" disabled={!!busy || !draft.trim()} onClick={() => void talk(openOffer)}>
                    {busy === `talk:${openOffer.id}` ? "……" : "说"}
                  </button>
                  <button type="button" className="tk-accept" disabled={!!busy} onClick={() => void accept(openOffer)}>
                    {busy === `accept:${openOffer.id}` ? "立契中……" : `就按 ${nego.currentPay} ${cur} 接下`}
                  </button>
                  <button type="button" className="tk-back" disabled={!!busy} onClick={() => { setOpenId(""); setDraft(""); }}>先搁着</button>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {view && view.history.length > 0 && (
        <section className="tk-sec" aria-label="已了结">
          <h4>已经了结的活计</h4>
          <ul className="tk-history">
            {view.history.slice(-6).reverse().map((h) => (
              <li key={`${h.id}-${h.completedRound ?? 0}`}>
                <span className={`tk-kind is-${h.kind}`}>{h.kind === "bounty" ? "悬赏" : "短工"}</span>
                {h.title}
                <em className="tk-history-by">
                  <RoleCardIndex card={cardFor(h.giver)} sagaId={roleSagaId} size={18} showSub={false} showTag={false} />
                  <span>处交差 · 实得 {h.pay} {h.currency}</span>
                </em>
              </li>
            ))}
          </ul>
        </section>
      )}

    </div>
  );
}
