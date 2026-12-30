"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { manuscriptKinds, textLimit, titleLimit, type ManuscriptBook } from "@/core/game/manuscript";
import css from "./ManuscriptDesk.module.css";

type Props = {
  book: ManuscriptBook;
  canWrite?: boolean;
  people: string[];
  act: (op: string, payload?: Record<string, unknown>) => Promise<boolean>;
  busy: boolean;
  error?: string;
};

export function ManuscriptDesk({ book, people, act, busy, error, canWrite=false }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sending = useRef(false);
  const [open, setOpen] = useState(false);
  const [compose, setWriting] = useState(canWrite);
  const writing=canWrite&&compose;
  const ready=(book.paper??0)>0&&!!book.inkstone;
  const label=canWrite?"书案":"随身手稿";
  const [kind, setKind] = useState<typeof manuscriptKinds[number]>("诗");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [selected, select] = useState("");
  const [recipient, choose] = useState("");
  const [pending, setPending] = useState(false);
  const [failure, fail] = useState("");
  const records = book?.records ?? [];
  const page = records.find(r => r.id === selected) ?? records[0];
  const names = Array.from(new Set(people.filter(Boolean)));
  const target = names.includes(recipient) ? recipient : "";
  const locked = busy || pending;

  useEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    if (node.showModal) node.showModal();
    else node.setAttribute("open", "");
    return () => node.close?.();
  }, [open]);

  function close() {
    if (pending) return;
    setOpen(false);
    fail("");
    choose("");
  }

  async function apply() {
    if (locked || sending.current) return;
    if (writing ? !ready||!text.trim() : !page?.mine || !target) return;
    sending.current = true;
    setPending(true);
    fail("");
    const rejected = writing ? "未能落笔，草稿仍在案上。" : "这份手稿未能送出，请核对持有人与在场名单。";
    try {
      const ok = writing
        ? await act("manuscriptWrite", { kind, title, text })
        : await act("manuscriptGive", { id: page.id, target });
      if (!ok) { fail(rejected); return; }
      if (writing) {
        setTitle("");
        setText("");
        select("");
        setWriting(false);
      }
      choose("");
    } catch {
      fail(rejected);
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  return <>
    <button type="button" data-testid="manuscript-desk" disabled={locked} onClick={() => setOpen(true)}>
      {label}<small>{canWrite?"纸 "+(book.paper??0)+" 张 · "+(book.inkstone?"砚台在手":"缺砚台"):"在手 "+records.filter(r=>r.mine).length+" 份 · 查阅或赠人"}</small>
    </button>
    {open && createPortal(
      <dialog ref={dialog} aria-label={label} className={css.desk}
        onCancel={e => { e.preventDefault(); close(); }}
        onClick={e => { if (e.target === e.currentTarget) close(); }}>
        <div className={css.frame}>
          <header>
            <b>{label}</b>
            {canWrite&&<button type="button" disabled={locked} aria-pressed={writing} onClick={() => { setWriting(true); fail(""); }}>落笔</button>}
            <button type="button" disabled={locked} aria-pressed={!writing} onClick={() => { setWriting(false); fail(""); }}>存稿 {records.length}</button>
            <button type="button" disabled={pending} aria-label={"合上"+label} onClick={close}>合上 ×</button>
          </header>
          {writing ? (
            <div className={css.paper}>
              <div className={css.tools}>
                <b>纸 · {book.paper??0} 张</b><b>砚 · {book.inkstone?"已备":"缺"}</b>
                <span>案上备有笔墨</span>
              </div>
              {!ready&&<p className={css.missing}>尚缺{[!book.paper&&"纸",!book.inkstone&&"砚台"].filter(Boolean).join("和")}。可到商业街的行商百货置办。</p>}
              <div className={css.row}>
                <div className={css.kinds} role="group" aria-label="体裁">
                  {manuscriptKinds.map(k => <button key={k} type="button" disabled={locked} aria-pressed={kind === k}
                    onClick={() => setKind(k)}>{k}</button>)}
                </div>
                <input aria-label="题名" placeholder="题名（可空）" maxLength={titleLimit} disabled={locked}
                  value={title} onChange={e => setTitle(e.target.value)} />
              </div>
              <textarea aria-label="正文" placeholder={kind === "信" ? "见字如晤……" : "在此落笔……"}
                maxLength={textLimit} value={text} disabled={locked||!ready} onChange={e => setText(e.target.value)} />
              <footer>
                <small>{text.length} / {textLimit} · 用纸一张，砚台留用 · 费 1 行动</small>
                <button className={css.primary} type="button" onClick={() => void apply()} data-op="manuscriptWrite" disabled={locked || !ready || !text.trim()}>收入行囊</button>
              </footer>
            </div>
          ) : page ? (
            <div className={css.paper}>
              <select aria-label="翻阅存稿" disabled={locked} value={page.id}
                onChange={e => { select(e.target.value); choose(""); fail(""); }}>
                {records.map((r,index) => <option value={r.id} key={r.id}>
                  {r.kind} · {r.title || "无题"} · 第 {records.length - index} 份 · {r.mine ? "在手" : r.holder}
                </option>)}
              </select>
              <small>{page.author}亲笔　现由{page.mine ? "你" : page.holder}持有{page.mine && " · 赠予费 1 行动"}</small>
              <pre>{page.text}</pre>
              {page.mine && <footer>
                <select aria-label="收件人" value={target} disabled={locked || !names.length} onChange={e => { choose(e.target.value); fail(""); }}>
                  <option value="">{names.length ? "选择在场收件人" : "此处无人可赠"}</option>
                  {names.map(name => <option key={name}>{name}</option>)}
                </select>
                <button className={css.primary} type="button" data-op="manuscriptGive" disabled={locked || !target}
                  onClick={() => void apply()}>当面赠予</button>
              </footer>}
            </div>
          ) : <p className={css.empty}>{canWrite?"案上尚无存稿，点「落笔」写一篇。":"手中暂无原稿。"}</p>}
          {failure && <p className={css.error} role="alert">{error || failure}</p>}
        </div>
      </dialog>, document.body)}
  </>;
}
