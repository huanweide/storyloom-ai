"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronUp, MessagesSquare, RefreshCw } from "lucide-react";
import css from "./TidingsDesk.module.css";

type Mode = "room" | "broker" | "host" | "book";
type Props = { sessionId: string; peer?: string; onChanged?: () => void; mode?: Mode };
type Quote = { key: string; price: number };
type Person = {
  id: string; name: string; role: string;
  offers: (Quote & { lead: string })[];
  bids?: Quote[]; hirePrice?: number;
};
type Note = { key: string; claim: string; source: string; via: string[]; place: string };
type View = {
  rev: string; place: string; currency: string; balance: number;
  people: Person[]; notes: Note[]; goods: { key: string; name: string }[];
};
type Action =
  | { op: "ask" | "tell"; person: string; text: string }
  | { op: "buy" | "sell" | "share" | "trace" | "hire" | "show"; person: string; key: string }
  | { op: "investigate"; key: string }
  | { op: "exchange"; person: string; key: string; text: string };
type Reply = { ok: true; view: View; message?: string } | { ok: false; error?: string };
type Tab = "交谈" | "买卖" | "听闻";
const tabs: Tab[] = ["交谈", "买卖", "听闻"];
const api = "/api/game/world/tidings";
const priced = (n?: number): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const short = (s: string) => s.length > 24 ? s.slice(0, 24) + "…" : s;

// 无版本或价签残缺时只能重读，不能借用上一场的价格。
function usable(v?: View) {
  const key = (s?: string) => typeof s === "string" && !!s.trim();
  const quote = (q: Quote) => key(q?.key) && priced(q.price);
  return !!v && key(v.rev) && key(v.currency) && priced(v.balance) && typeof v.place === "string" &&
    Array.isArray(v.people) && v.people.every(p => key(p?.id) && key(p.name) &&
      Array.isArray(p.offers) && p.offers.every(o => quote(o) && key(o.lead)) &&
      (p.bids == null || Array.isArray(p.bids) && p.bids.every(quote))) &&
    Array.isArray(v.notes) && v.notes.every(n => key(n?.key) && key(n.claim) && Array.isArray(n.via)) &&
    Array.isArray(v.goods) && v.goods.every(g => key(g?.key) && key(g.name));
}

function Picker<T>({ label, rows, selected, nameOf, choose }: {
  label: string; rows: T[]; selected: T; nameOf: (row: T) => string; choose: (row: T) => void;
}) {
  const labels = rows.map(nameOf);
  return (
    <select className={css.picker} aria-label={label} value={rows.indexOf(selected)}
      onChange={e => choose(rows[Number(e.currentTarget.value)])}>
      {labels.map((name, i) => <option key={i} value={i}>
        {labels.indexOf(name) === labels.lastIndexOf(name) ? name : (i + 1) + " · " + name}
      </option>)}
    </select>
  );
}

function Heard({ notes, note, choose }: { notes: Note[]; note: Note; choose: (key: string) => void }) {
  const route = [note.source, ...note.via].filter(Boolean);
  return (
    <div className={css.heard}>
      {notes.length > 1 && <Picker label="我的听闻" rows={notes} selected={note}
        nameOf={n => short(n.claim)} choose={n => choose(n.key)} />}
      <div className={css.claim}>{note.claim}</div>
      <div className={css.trail}>
        {note.place && <span>{note.place}</span>}
        {route.length > 0 && <span>{route.join(" → ")}</span>}
      </div>
    </div>
  );
}

export function TidingsDesk({ sessionId, mode = "room", onChanged, peer }: Props) {
  return <Desk key={JSON.stringify([sessionId, mode, peer])} {...{ sessionId, mode, onChanged, peer }} />;
}

function Desk({ sessionId, mode, onChanged, peer }: Props & { mode: Mode }) {
  const id = useId();
  const [open, setOpen] = useState(!!peer);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>();
  const [tab, setTab] = useState<Tab>(mode === "broker" ? "买卖" : mode === "book" ? "听闻" : "交谈");
  const [personId, setPerson] = useState("");
  const [offerId, setOffer] = useState("");
  const [noteId, setNote] = useState("");
  const [goodId, setGood] = useState("");
  const [words, setWords] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const active = useRef<{ controller: AbortController; writing: boolean } | null>(null);

  useEffect(() => () => {
    active.current?.controller.abort();
    active.current = null;
  }, []);

  async function request(action?: Action) {
    // 同一轮渲染内连点也只收一次。收起面板不中断已送出的交易。
    if (active.current || (action && !view)) return;
    const controller = new AbortController();
    const pending = { controller, writing: !!action };
    active.current = pending;
    const timer = window.setTimeout(() => controller.abort(), 20000);
    controller.signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
    setBusy(true);
    setError("");
    setMessage("");
    const read = () => fetch(api + "?" + new URLSearchParams({ sessionId, mode }), {
      cache: "no-store", signal: controller.signal,
    });
    let changed = false;
    try {
      let response = action ? await fetch(api, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ sessionId, mode, rev: view!.rev, ...action }),
      }) : await read();
      if (active.current !== pending) return;
      const stale = action && response.status === 409;
      if (stale) {
        // 情形已变，只重读一次。不能拿新价签自动重放旧交易。
        setView(undefined);
        setWords("");
        response = await read();
      }
      const result: Reply = await response.json();
      if (active.current !== pending) return;
      if (!response.ok || !result.ok) {
        const reason = !result.ok && response.status < 500 ? result.error : undefined;
        setError(typeof reason === "string" && reason.length <= 100 && /[\u4e00-\u9fff]/.test(reason)
          && !/[\r\n{}<>]|Error:|Exception|Prisma/i.test(reason) ? reason : "一时没问清。");
        if (response.status >= 500) setView(undefined);
        return;
      }
      const next = result.view;
      if (!usable(next)) {
        setView(undefined);
        setError("一时没问清。");
        return;
      }
      setView(next);
      setWords("");
      setMessage(stale ? "席间情形已有变化。" : result.message || "");
      changed = !!action && !stale;
    } catch {
      if (active.current !== pending) return;
      setView(undefined);
      setError(action ? "没等到回音，先核对一下方才的事。" : "一时没听清。");
    } finally {
      window.clearTimeout(timer);
      if (active.current === pending) {
        active.current = null;
        setBusy(false);
      }
    }
    if (changed) onChanged?.();
  }

  // 上级人物或档案变化会重建这个组件，卸载时中断旧请求。
  useEffect(() => {
    if (peer) void request();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peer]);
  function toggle() {
    setOpen(!open);
    if (open) {
      setWords("");
      if (active.current && !active.current.writing) {
        active.current.controller.abort();
        active.current = null;
        setBusy(false);
      }
    } else if (!active.current) {
      setView(undefined);
      void request();
    }
  }
  const matches = view?.people.filter(p=>p.name===peer) ?? [];
  const person = peer ? (matches.length===1 ? matches[0] : undefined) : view?.people.find(p => p.id === personId) ?? view?.people[0];
  const note = view?.notes.find(n => n.key === noteId) ?? view?.notes[0];
  const good = view?.goods.find(g => g.key === goodId) ?? view?.goods[0];
  const offer = person?.offers.find(o => o.key === offerId) ?? person?.offers[0];
  const bid = person?.bids?.find(b => b.key === note?.key)?.price;
  const money = (amount: number) => amount + " " + view?.currency;
  const page = person ? tab : "听闻";
  const wordsReady = words.trim().length > 0 && words.length <= 160;
  const heard = view && note && <Heard notes={view.notes} note={note} choose={setNote} />;

  return (
    <div className={css.desk} data-mode={mode}>
      <div className={css.heading}>
        {!peer && <button className={css.toggle} type="button" aria-expanded={open} aria-controls={open ? id : undefined}
          onClick={toggle}>
          <MessagesSquare size={16} aria-hidden="true" />{open ? "收起听闻" : "听闻与打听"}
          {open ? <ChevronUp size={15} aria-hidden="true"/> : <ChevronDown size={15} aria-hidden="true"/>}
        </button>}
        {open && view && <>
          <span className={css.place}>{view.place}</span>
          <strong className={css.balance}>{money(view.balance)}</strong>
          <button className={css.refresh} type="button" aria-label="再听一回" disabled={busy} onClick={() => void request()}>
            <RefreshCw size={14} aria-hidden="true"/>
          </button>
        </>}
      </div>
      {open && <div className={css.body} id={id} aria-busy={busy}>
        {busy && <div className={css.muted} role="status">听着呢…</div>}
        {error && <div role="alert" className={css.error}>{error}</div>}
        {!busy && !view && <button type="button" onClick={() => void request()}>再听一回</button>}
        {message && <div role="status" className={css.reply}>{message}</div>}
        {view && peer && !person && <div className={css.muted}>{matches.length ? "眼下有同名的人，认不准是谁。" : "对方不在此处或不便交谈。"}</div>}
        {view && (!peer || person) && <fieldset className={css.content} disabled={busy}>
          {person && <>
            {!peer && <Picker label="交谈对象" rows={view.people} selected={person}
              nameOf={p => [p.name, p.role].filter(Boolean).join(" · ")}
              choose={p => { setPerson(p.id); setWords(""); setOffer(""); setMessage(""); setError(""); }} />}
            <div className={css.tabs} role="group" aria-label="说些什么">
              {tabs.map(t => <button type="button" key={t} aria-pressed={page === t} onClick={() => setTab(t)}>{t}</button>)}
            </div>
          </>}
          {page === "交谈" && person && <>
            <textarea className={css.words} rows={2} aria-label="要说的话" maxLength={160}
              placeholder="想问什么，或有话要传…" value={words} onChange={e => setWords(e.target.value)} />
            <div className={css.actions}>
              <button type="button" className={css.primary} disabled={!wordsReady}
                onClick={() => void request({ op:"ask", person:person.id, text:words.trim() })}>问一句</button>
              <button type="button" disabled={!wordsReady}
                onClick={() => void request({ op:"tell", person:person.id, text:words.trim() })}>放出风声</button>
            </div>
            {good && <div className={css.goods}>
              <Picker label="要亮出的物件" rows={view.goods} selected={good} nameOf={g => g.name} choose={g => setGood(g.key)} />
              <button type="button" onClick={() => void request({ op:"show", person:person.id, key:good.key })}>亮给对方看</button>
            </div>}
          </>}
          {page === "买卖" && person && <>
            {offer ? <>
              {person.offers.length > 1 && <Picker label="对方的消息" rows={person.offers} selected={offer}
                nameOf={o => short(o.lead)} choose={o => setOffer(o.key)} />}
              <div className={css.claim}>{offer.lead}</div>
              {priced(offer.price) && <div className={css.actions}>
                <button type="button" className={css.primary} disabled={view.balance < offer.price}
                  onClick={() => void request({ op:"buy", person:person.id, key:offer.key })}>买下 · {money(offer.price)}</button>
                {view.balance < offer.price && <span className={css.muted}>钱袋不足</span>}
              </div>}
            </> : <div className={css.muted}>对方眼下没有待售的消息。</div>}
            {note && <>
              <div className={css.subhead}>我的听闻</div>
              {heard}
              <div className={css.actions}>
                {offer && <button type="button"
                  onClick={() => void request({ op:"exchange", person:person.id, key:note.key, text:offer.key })}>换这条</button>}
                {priced(bid) && <button type="button"
                  onClick={() => void request({ op:"sell", person:person.id, key:note.key })}>卖出 · 收 {money(bid)}</button>}
                {!priced(bid) && <span className={css.muted}>对方未出价。</span>}
              </div>
            </>}
          </>}
          {page === "听闻" && (note ? <>
            {heard}
            <div className={css.actions}>
              <button type="button" className={css.primary}
                onClick={() => void request({ op:"investigate", key:note.key })}>实地查看</button>
              {person && <>
                <button type="button" onClick={() => void request({ op:"trace", person:person.id, key:note.key })}>追问来路</button>
                <button type="button" onClick={() => void request({ op:"share", person:person.id, key:note.key })}>透露这条</button>
                {priced(person.hirePrice) && <button type="button" disabled={view.balance < person.hirePrice}
                  onClick={() => void request({ op:"hire", person:person.id, key:note.key })}>托人打听 · {money(person.hirePrice)}</button>}
              </>}
            </div>
          </> : <div className={css.muted}>眼下没有记下的听闻。</div>)}
        </fieldset>}
      </div>}
    </div>
  );
}
