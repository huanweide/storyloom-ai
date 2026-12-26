"use client";
/**
 * 提示词工坊（v3.51.0；v3.54.0 起并入「语气」界面，不再单独占互动顶栏入口）—— 固化提示词界面
 *
 * 斯瑞批注：「生图提示词可自定义，放到一个单独提示词界面右侧 UI 替代原有的话语 UI，所有固化提示词放那里，可以让玩家修改」。
 * 浮在互动坞右侧（同钱囊/衣装面板的位置），列出三条会真正发给模型的固化提示词：
 *   · 画像 · 衣着立绘提示词（生图）
 *   · 全身玩法 · 她的一拍回应
 *   · 赠银 · 钱的回声
 * 每条可改 {{变量}}、保存即生效（存进会话 extensions.promptOverrides），可单条或全部恢复默认。
 */
import React, { useEffect, useState } from "react";

interface PromptItem {
  id: string;
  title: string;
  where: string;
  hint: string;
  placeholders: string[];
  defaultText: string;
  override: string;
  effective: string;
  customized: boolean;
}

export function PromptStudioPanel({ sessionId, onClose, initialId }: { sessionId: string; onClose: () => void; initialId?: string }) {
  const [items, setItems] = useState<PromptItem[]>([]);
  const [sel, setSel] = useState<string>(initialId || "outfit_edit");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [maxLen, setMaxLen] = useState(3000);

  async function load() {
    try {
      const r = await fetch(`/api/game/world/prompts?sessionId=${encodeURIComponent(sessionId)}`).then((x) => x.json());
      if (!r?.ok) { setErr(r?.error || "读取失败"); return; }
      const list: PromptItem[] = Array.isArray(r.items) ? r.items : [];
      setItems(list);
      if (typeof r.maxLen === "number") setMaxLen(r.maxLen);
      const d: Record<string, string> = {};
      for (const it of list) d[it.id] = it.effective;
      setDrafts(d);
      setSel((prev) => (prev && list.some((i) => i.id === prev) ? prev : list[0]?.id || ""));
    } catch { setErr("网络不稳，读不到提示词。"); }
  }
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [sessionId]);

  const cur = items.find((i) => i.id === sel) || null;
  const draft = cur ? (drafts[cur.id] ?? cur.effective) : "";
  const dirty = !!cur && draft.trim() !== cur.effective.trim();

  async function save(text: string | null) {
    if (!cur) return;
    setBusy(true); setErr(""); setMsg("");
    try {
      const r = await fetch("/api/game/world/prompts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, id: cur.id, text: text === null ? "" : text }),
      }).then((x) => x.json());
      if (!r?.ok) { setErr(r?.error || "保存失败"); return; }
      const list: PromptItem[] = Array.isArray(r.items) ? r.items : [];
      setItems(list);
      const d: Record<string, string> = {};
      for (const it of list) d[it.id] = it.effective;
      setDrafts(d);
      setMsg(text === null || !text.trim() ? "已恢复默认。" : "已保存生效——下一次使用这个玩法时即按你改的来。");
    } catch { setErr("网络不稳，没保存上。"); } finally { setBusy(false); }
  }

  async function resetAll() {
    setBusy(true); setErr(""); setMsg("");
    try {
      const r = await fetch("/api/game/world/prompts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, resetAll: true }),
      }).then((x) => x.json());
      if (!r?.ok) { setErr(r?.error || "恢复失败"); return; }
      const list: PromptItem[] = Array.isArray(r.items) ? r.items : [];
      setItems(list);
      const d: Record<string, string> = {};
      for (const it of list) d[it.id] = it.effective;
      setDrafts(d);
      setMsg("已全部恢复默认。");
    } catch { setErr("网络不稳，没恢复上。"); } finally { setBusy(false); }
  }

  return (
    <aside className="di-panel pr-panel" aria-label="提示词工坊" data-studio="prompts" style={{ position: "fixed", inset: "0 0 0 auto", width: "min(560px, 100vw)", maxWidth: "96vw", height: "100%", zIndex: 80, borderRadius: 0 }}>
      <div className="di-top">
        <button type="button" className="di-back" onClick={onClose}>‹ 返回互动</button>
        <strong className="di-title">提示词工坊 · 固化提示词</strong>
        <button type="button" className="di-close" aria-label="关闭提示词" onClick={onClose}>✕</button>
      </div>
      <div className="di-scroll custom-scrollbar">
        <p className="pr-note">这里是可以让玩家亲手改的「台本」。改完点保存，下一次这个玩法就叫它来演——不用重启、不用等版本更新。<b>{"{{变量}}"}</b> 会在使用那一刻换成真实内容。</p>
        <div className="pr-tabs" role="tablist" aria-label="提示词条目">
          {items.map((it) => (
            <button key={it.id} type="button" role="tab" aria-selected={sel === it.id}
              className={`pr-tab${sel === it.id ? " is-on" : ""}${it.customized ? " is-custom" : ""}`}
              data-prompt={it.id} onClick={() => { setSel(it.id); setMsg(""); setErr(""); }}>
              <span className="pr-tab-name">{it.title}</span>
              {it.customized && <span className="pr-tab-dot" title="已自定义">已改</span>}
            </button>
          ))}
        </div>
        {!cur && <p className="at-note">{err || "读取中…"}</p>}
        {cur && (
          <section className="pr-edit">
            <p className="ft-sec-h">{cur.title}{cur.customized ? " · 已自定义" : " · 默认"}</p>
            <p className="pr-where">生效于：{cur.where}</p>
            <p className="at-note">{cur.hint}</p>
            <p className="pr-vars">可用变量：{cur.placeholders.map((p) => <code key={p} className="pr-var">{`{{${p}}}`}</code>)}</p>
            <textarea className="ft-input pr-text" aria-label={`${cur.title} 提示词`} value={draft} maxLength={maxLen}
              onChange={(e) => setDrafts((d) => ({ ...d, [cur.id]: e.target.value }))} spellCheck={false} />
            <p className="pr-meta"><span>已填 {draft.length} / {maxLen} 字</span>{dirty && <span className="pr-dirty">有未保存的改动</span>}</p>
            {err && <p className="di-err pr-err" role="alert">{err}</p>}
            {msg && <p className="pr-msg" role="status">{msg}</p>}
            <div className="pr-actions">
              <button type="button" className="ec-btn ec-primary pr-save" disabled={busy || !dirty} onClick={() => void save(draft)}>{busy ? "保存中…" : "保存并生效"}</button>
              <button type="button" className="ec-btn pr-reset" disabled={busy || !cur.customized} onClick={() => void save(null)}>恢复默认</button>
              <button type="button" className="ec-btn pr-reset-all" disabled={busy || !items.some((i) => i.customized)} onClick={() => void resetAll()}>全部恢复默认</button>
            </div>
            <p className="at-note">保存的是你当前这条会话里的设置，换章也跟着走。画像改过提示词后会重新画一张新的（旧图留作照片，不会被当成新图）。</p>
          </section>
        )}
      </div>
    </aside>
  );
}
