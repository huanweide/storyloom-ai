"use client";

import { useState } from "react";
import type { CustomStyleEntry, EntryLayer } from "@/core/style-spec";
import {
  PRIVATE_PROSE, PROSE_NOTES_LIMIT, PROSE_TEXT, PROSE_TITLE, PROSE_VERSION,
  PROSE_LAYERS, PROSE_STYLE_LIMIT, PROSE_NAME_LIMIT, PROSE_PROMPT_LIMIT,
  normalizeProseStyle, proseStyleError, type GameProseStyle,
} from "@/core/game/game-prose";
import { findProsePreset, PROSE_PRESETS } from "@/core/game/prose-presets";
import styles from "./GameProseEditor.module.css";

export type BookProseProps = {
  saved?: GameProseStyle;
  save: (style: GameProseStyle) => Promise<void>;
};

function Layer({label, value, onChange}: {
  label: string; value: EntryLayer; onChange: (layer: EntryLayer) => void;
}) {
  return (
    <select aria-label={label} value={value} onChange={e => onChange(e.target.value as EntryLayer)}>
      {Object.entries(PROSE_LAYERS).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  );
}

export function GameProseEditor({ saved, save }: BookProseProps) {
  const [draft, setDraft] = useState<GameProseStyle>(saved ?? {});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [removing, setRemoving] = useState(false);

  const anti = draft.antiAi !== false;
  const notes = draft.notes ?? "";
  const entries = draft.customStyles ?? [];
  const custom = entries.find(entry => entry.id === draft.customId);
  const active = findProsePreset(draft.preset);
  const error = proseStyleError(draft);
  const dirty = !!error || JSON.stringify(normalizeProseStyle(draft)) !== JSON.stringify(normalizeProseStyle(saved));
  const canReset = !!(draft.disabled || !anti || active || custom || notes || draft.antiLayer || draft.notesLayer || draft.presetLayers);

  function replace(next: GameProseStyle) {
    setDraft(next);
    setStatus("");
    setRemoving(false);
  }
  function change(patch: Partial<GameProseStyle>) {
    replace({...draft, ...patch});
  }
  function edit(patch: Partial<CustomStyleEntry>) {
    change({customStyles:entries.map(entry => entry.id === draft.customId ? {...entry,...patch} : entry)});
  }
  function add() {
    const id = crypto.randomUUID?.() ?? "s_" + Date.now();
    change({preset:undefined,customId:id,customStyles:[...entries,{id,title:"",raw:"",layer:"depth1"}]});
  }
  async function persist() {
    if (busy || !dirty) return;
    if (error) {
      // 有多张尚未保存的草稿时，回到第一张要补全的文风。
      const index = entries.findIndex((_,i)=>proseStyleError({customStyles:entries.slice(0,i+1)}));
      if (index >= 0) change({preset:undefined,customId:entries[index].id});
      setStatus(error);
      return;
    }
    setBusy(true);
    setStatus("");
    const next = normalizeProseStyle(draft) ?? {};
    try {
      await save(next);
      replace(next);
      setStatus("已保存");
    } catch {
      setStatus("保存失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.editor} aria-label="叙事文风" aria-busy={busy}>
      {draft.disabled && <div className={styles.row}>
        <span>原文风已停用</span>
        <button type="button" disabled={busy} onClick={()=>change({disabled:undefined})}>重新启用</button>
      </div>}
      <fieldset disabled={busy || draft.disabled} className={styles.fields}>
        <div className={styles.system}>
          <div className={styles.heading}>
            <h4>去 AI 味 <small>{PROSE_VERSION}</small></h4>
            <button type="button" role="switch" aria-label={PROSE_TITLE} aria-checked={anti}
              onClick={()=>change({antiAi:anti ? false : undefined})}>{anti ? "已应用" : "未应用"}</button>
          </div>
          <div className={styles.row}>
            <span>注入层级</span>
            <Layer label="去 AI 味注入层级" value={draft.antiLayer ?? "system"} onChange={antiLayer=>change({antiLayer})}/>
          </div>
          <details className={styles.protocol}>
            <summary>查看提示词</summary>
            <p>{PROSE_TEXT}</p>
          </details>
          {anti && <p className={styles.preview}>{PROSE_TEXT.split("\n")[0]}</p>}
        </div>

        <fieldset aria-label="选择文风" className={styles.options}>
          {[{id:undefined,name:"默认"},...PROSE_PRESETS].map(item=>(
            <label key={item.id ?? "default"}>
              <input type="radio" name="book-prose-mode" value={item.id ?? "default"}
                checked={!custom && draft.preset===item.id}
                onChange={()=>change({preset:item.id,customId:undefined})}/>
              <span>{item.name}</span>
            </label>
          ))}
        </fieldset>
        <div className={styles.library}>
          <select aria-label="自定义文风" value={custom?.id ?? ""} disabled={!entries.length}
            onChange={e=>change({customId:e.target.value || undefined,preset:undefined})}>
            <option value="">自定义文风</option>
            {entries.map((entry,i)=><option key={entry.id} value={entry.id}>{entry.title.trim() || "未命名 " + (i+1)}</option>)}
          </select>
          <button type="button" disabled={entries.length>=PROSE_STYLE_LIMIT} onClick={add}>
            {entries.length>=PROSE_STYLE_LIMIT ? "已满" : "新建文风"}
          </button>
        </div>
        {custom ? (
          <div className={styles.custom} key={custom.id}>
            <label htmlFor="book-prose-name">文风名称</label>
            <input id="book-prose-name" autoFocus={!custom.title} placeholder="给文风取个名字"
              value={custom.title} maxLength={PROSE_NAME_LIMIT} onChange={e=>edit({title:e.target.value})}/>
            <div className={styles.label}>
              <label htmlFor="book-prose-prompt">文风提示词</label>
              <Layer label="自定义文风注入层级" value={custom.layer} onChange={layer=>edit({layer})}/>
            </div>
            <textarea id="book-prose-prompt" rows={7} value={custom.raw} placeholder="粘贴或输入提示词…"
              onChange={e=>edit({raw:e.target.value})}/>
            <div className={styles.row}>
              <small>{custom.raw.length} / {PROSE_PROMPT_LIMIT}</small>
              {removing ? <div>
                <button type="button" onClick={()=>setRemoving(false)}>取消</button>
                <button type="button" onClick={()=>change({customId:undefined,customStyles:entries.filter(entry=>entry.id!==custom.id)})}>确认移除</button>
              </div> : <button type="button" onClick={()=>setRemoving(true)}>移除</button>}
            </div>
          </div>
        ) : active ? (
          <div className={styles.copy} key={active.id}>
            <div className={styles.label}>
              <b>{active.name}</b>
              <Layer label="预设文风注入层级" value={draft.presetLayers?.[active.id] ?? "system"}
                onChange={layer=>change({presetLayers:{...draft.presetLayers,[active.id]:layer}})}/>
            </div>
            <figure className={styles.sample}>
              <figcaption>{active.subtitle}</figcaption>
              <blockquote>{active.sample}</blockquote>
            </figure>
            <h5>提示词</h5>
            <p>{active.prompt}</p>
            <details>
              <summary>分场笔法</summary>
              <p><b>正文　</b>{active.cue.story}</p>
              <p><b>交手　</b>{active.cue.battle}</p>
              <p><b>幕后　</b>{active.cue.offscreen}</p>
            </details>
          </div>
        ) : null}
        <div className={styles.label}>
          <label htmlFor="book-prose-notes">本书补充</label>
          <Layer label="本书补充注入层级" value={draft.notesLayer ?? "depth0"} onChange={notesLayer=>change({notesLayer})}/>
        </div>
        <textarea id="book-prose-notes" value={notes} rows={3} maxLength={PROSE_NOTES_LIMIT}
          placeholder="写下本书共用的偏好…" onChange={e=>change({notes:e.target.value})}/>
        <div className={styles.row}>
          <small>{notes.length} / {PROSE_NOTES_LIMIT}</small>
          <button type="button" disabled={!canReset} onClick={()=>replace({customStyles:entries})}>恢复默认</button>
        </div>
        {!draft.disabled && <details className={styles.protocol}>
          <summary>幕后心声</summary>
          <p>{PRIVATE_PROSE}</p>
        </details>}
      </fieldset>
      <div className={styles.actions}>
        <span role="status">{status || (dirty ? "未保存" : "")}</span>
        <button type="button" disabled={!dirty || busy} onClick={()=>replace(saved ?? {})}>撤销</button>
        <button type="button" disabled={!dirty || busy} onClick={persist}>{busy ? "保存中" : "保存"}</button>
      </div>
    </section>
  );
}
