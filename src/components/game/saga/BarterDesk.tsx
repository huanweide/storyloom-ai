"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronUp, RefreshCw, Scale } from "lucide-react";
import styles from "./BarterDesk.module.css";

type Props = {
  sessionId: string;
  spot: "field" | "town";
  peer?: string;
  region?: string;
  sceneRev?: number;
  onChanged?: () => void;
};
type Good = { key: string; name: string };
type Quote = Good & { price: number };
type Person = Good & { role: string; sells: Quote[]; buys: Quote[]; gifts: Good[] };
type View = { rev: string; place: string; currency: string; balance: number; people: Person[] };
type Result = { ok: true; view: View; message?: string } | { ok: false; error?: string };
type Action = { op: "buy" | "sell" | "give"; key: string } | { op: "say"; text: string };
const endpoint = "/api/game/world/barter";
const tabs = ["买入", "卖出", "赠予"] as const;
const amount = (n: number) => Number.isSafeInteger(n) && n >= 0;

// 同名的人和物可以并存。序号只用于区分画面上的选项，交割始终用原键。
function labels(names: string[]) {
  return names.map((name, i) => names.indexOf(name) === names.lastIndexOf(name) ? name : name + " · " + (i + 1));
}
function valid(v: View) {
  const good = (g: Good) => typeof g?.key === "string" && !!g.key && typeof g.name === "string" && !!g.name;
  const quote = (q: Quote) => good(q) && amount(q.price);
  const unique = (rows: Good[]) => Array.isArray(rows) && new Set(rows.map(r => r?.key)).size === rows.length;
  return typeof v?.rev === "string" && !!v.rev && typeof v.place === "string" &&
    typeof v.currency === "string" && amount(v.balance) && unique(v.people) &&
    v.people.every(p => good(p) && unique(p.sells) && p.sells.every(quote) &&
      unique(p.buys) && p.buys.every(quote) && unique(p.gifts) && p.gifts.every(good));
}
function refusal(result: Result, status: number) {
  const msg = !result.ok && result.error;
  return status < 500 && typeof msg === "string" && /[\u4e00-\u9fff]/.test(msg) && msg.length <= 140 &&
    !/[\n{}<>]|Prisma|Error:/.test(msg) ? msg : "这笔买卖一时没谈妥。";
}

export function BarterDesk(props: Props) {
  // 同处的场景刷新要留下刚才的收据，换存档或地区则从头问价。
  return <Counter key={JSON.stringify([props.sessionId, props.spot, props.region, props.peer])} {...props} />;
}

function Counter({ sessionId, spot, region, sceneRev, onChanged, peer }: Props) {
  const panel = useId();
  const [open, setOpen] = useState(!!peer);
  const [snapshot, setSnapshot] = useState<{ stamp?: number; view: View }>();
  const [personKey, select] = useState("");
  const [tab, setTab] = useState<typeof tabs[number]>("买入");
  const [giftKey, pickGift] = useState("");
  const [text, write] = useState("");
  const [receipt, setReceipt] = useState("");
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);
  const active = useRef<AbortController | null>(null);
  const onRefresh = useRef(onChanged);
  const stamp = spot === "field" ? sceneRev : undefined;
  const ready = !!sessionId && (spot === "town" || (!!region && Number.isSafeInteger(sceneRev) && sceneRev! >= 0));
  const view = snapshot && snapshot.stamp === stamp ? snapshot.view : undefined;
  const matches = view?.people.filter(p=>p.name===peer) ?? [];
  const person = peer ? (matches.length===1 ? matches[0] : undefined) : view?.people.find(p => p.key === personKey) ?? view?.people[0];
  const names = labels(view?.people.map(p => [p.name, p.role].filter(Boolean).join(" · ")) ?? []);
  const quotes = (tab === "买入" ? person?.sells : person?.buys) ?? [];
  const quoted = labels(quotes.map(q => q.name));
  const gift = person?.gifts.find(g => g.key === giftKey);
  const price = (n: number) => n + " " + view?.currency;
  useEffect(() => { onRefresh.current = onChanged; }, [onChanged]);
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  useEffect(() => {
    if (!open || !ready || view || saving) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20000);
    let disposed = false;
    const params = new URLSearchParams({ sessionId, spot });
    if (spot === "field") {
      params.set("region", region!);
      params.set("sceneRev", String(stamp));
    }
    write("");
    pickGift("");
    async function read() {
      try {
        const response = await fetch(endpoint + "?" + params, { cache: "no-store", signal: controller.signal });
        const result: Result = await response.json();
        if (disposed) return;
        if (!response.ok || !result.ok) {
          setReadError(refusal(result, response.status));
          if (response.status === 409 && spot === "field") onRefresh.current?.();
          return;
        }
        if (!valid(result.view)) throw Error();
        setSnapshot({ stamp, view: result.view });
        setReadError("");
      } catch {
        if (!disposed) setReadError("一时没问到价。");
      } finally {
        window.clearTimeout(timer);
      }
    }
    void read();
    return () => { disposed = true; controller.abort(); window.clearTimeout(timer); };
  }, [open, ready, view, saving, retry, sessionId, spot, region, stamp]);

  function reread() {
    if (active.current) return;
    setSnapshot(undefined);
    setError("");
    setReadError("");
    setRetry(n => n + 1);
  }

  async function deal(action: Action) {
    if (!view || !person || !open || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 20000);
    controller.signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
    setSaving(true);
    setError("");
    let refresh = false;
    try {
      const response = await fetch(endpoint, {
        method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId, spot, ...(spot === "field" ? { region, sceneRev } : {}),
          rev: view.rev, person: person.key, ...action,
        }),
      });
      const result: Result = await response.json();
      if (active.current !== controller) return;
      if (response.status === 409) {
        // 重新取得现场和价签。拒绝自动用新报价重放原动作。
        setSnapshot(undefined);
        setReceipt("");
        setError(refusal(result, response.status));
        refresh = spot === "field";
      } else if (!response.ok || !result.ok) {
        setReceipt("");
        setError(refusal(result, response.status));
        if (response.status >= 500) setSnapshot(undefined);
      } else {
        if (!valid(result.view)) throw Error();
        setReceipt(result.message || "");
        setSnapshot({ stamp, view: result.view });
        pickGift("");
        write("");
        refresh = true;
      }
    } catch {
      if (active.current !== controller) return;
      setSnapshot(undefined);
      setReceipt("");
      setError("没收到回话，请核对钱物。");
      refresh = spot === "field";
    } finally {
      window.clearTimeout(timer);
      if (active.current === controller) {
        active.current = null;
        setSaving(false);
      }
    }
    if (refresh) onRefresh.current?.();
  }

  return (
    <div className={styles.desk} data-spot={spot}>
      <div className={styles.line}>
        {!peer && <button className={styles.toggle} type="button" aria-expanded={open} aria-controls={open ? panel : undefined}
          onClick={() => {
            if (open && !active.current) { setSnapshot(undefined); pickGift(""); write(""); }
            setOpen(!open);
          }}>
          <Scale size={16} aria-hidden="true" />{open ? "收起交易" : "当面交易"}
          {open ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
        </button>}
        {open && view && <>
          <span className={styles.place}>{view.place}</span>
          <strong className={styles.purse}>{price(view.balance)}</strong>
          <button className={styles.reload} type="button" aria-label="重看报价" disabled={saving} onClick={reread}>
            <RefreshCw size={14} aria-hidden="true" />
          </button>
        </>}
      </div>
      {open && <div id={panel} className={styles.body} aria-busy={saving || (ready && !view && !readError)}>
        {receipt && <div className={styles.receipt} role="status">{receipt}</div>}
        {(error || readError) && <div className={styles.error} role="alert">{[error,readError].filter(Boolean).join(" ")}</div>}
        {!ready && <div className={styles.dim}>眼下不在交易的地方。</div>}
        {ready && !view && readError && <button type="button" onClick={reread}>重看报价</button>}
        {view && !person && <div className={styles.dim}>{peer ? matches.length ? "眼下有同名的人，认不准是谁。" : "对方不在此处或不便交易。" : "眼下无人同你交易。"}</div>}
        {view && person && <fieldset disabled={saving} className={styles.controls}>
          {!peer && <select aria-label="交易对象" value={view.people.indexOf(person)}
            onChange={e => {
              select(view.people[Number(e.target.value)].key);
              pickGift(""); write(""); setReceipt(""); setError(""); setTab("买入");
            }}>
            {names.map((name, i) => <option key={view.people[i].key} value={i}>{name}</option>)}
          </select>}
          <div className={styles.tabs} role="group" aria-label="交易方式">
            {tabs.map(t => <button key={t} type="button" aria-pressed={t === tab}
              onClick={() => { setTab(t); pickGift(""); setError(""); }}>{t}</button>)}
          </div>
          {tab === "赠予" ? (person.gifts.length ? <div className={styles.gift}>
            <select aria-label="相赠的物件" value={gift ? person.gifts.indexOf(gift) : ""}
              onChange={e => pickGift(e.target.value === "" ? "" : person.gifts[Number(e.target.value)].key)}>
              <option value="">选一件相赠</option>
              {labels(person.gifts.map(g => g.name)).map((name, i) =>
                <option key={person.gifts[i].key} value={i}>{name}</option>)}
            </select>
            <button type="button" disabled={!gift} className={styles.give}
              onClick={() => gift && void deal({op:"give",key:gift.key})}>确认赠予{names[view.people.indexOf(person)]}</button>
          </div> : <span className={styles.dim}>没有合适的赠物。</span>) : (
            quotes.length ? <div className={styles.quotes}>{quotes.map((q,i) => {
              const buying = tab === "买入", short = buying && q.price > view.balance;
              const verb = buying ? "买下" : "卖出";
              return <button type="button" key={q.key} className={styles.quote} disabled={short}
                aria-label={verb + " " + quoted[i] + " · " + price(q.price) + (short ? " · 钱不够" : "")}
                onClick={() => void deal({op:buying ? "buy" : "sell",key:q.key})}>
                <span>{quoted[i]}</span><strong>{price(q.price)}</strong>
                <em>{short ? "钱不够" : verb}</em>
              </button>;
            })}</div> : <span className={styles.dim}>{tab === "买入" ? "对方眼下没有出手的货。" : "对方眼下没有要收的货。"}</span>
          )}
          <div className={styles.talk}>
            <textarea aria-label="当面对话" aria-describedby={panel+"-hint"} rows={2} maxLength={160}
              placeholder="想谈哪件东西？" value={text} onChange={e => write(e.target.value)} />
            <button type="button" disabled={!text.trim() || text.length > 160}
              onClick={() => void deal({op:"say",text:text.trim()})}>照原话说</button>
          </div>
          <span className={styles.dim} id={panel+"-hint"}>说定买卖或赠送，就会当面交割。</span>
        </fieldset>}
      </div>}
    </div>
  );
}
