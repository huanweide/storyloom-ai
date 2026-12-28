"use client";
import { useEffect, useRef, useState } from "react";
import { composePortraitPrompt } from "@/core/game/avatar";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import type { CharacterSheet } from "./CharacterSheetPanel";
import styles from "./CardPractice.module.css";

type Preview = { preview: string; prompt: string; version: number; stage: string };
type Props = {
  sheet: CharacterSheet;
  sagaId: string;
  current: string;
  onSaved: (patch: {
    avatarVersion: number;
    avatarPrompt: string;
    gender?: string;
    genderInferred?: boolean;
  }) => void;
  close: () => void;
};

export function PortraitStudio({ sheet, sagaId, current, onSaved, close }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const locked =
    !!sheet.family?.childId &&
    (sheet.family.stage !== "adult" || Number(sheet.family.age ?? sheet.age ?? 0) < 18);
  const original = composePortraitPrompt({ ...sheet, age: String(sheet.age ?? "") }).slice(0, 500);
  const [prompt, setPrompt] = useState(sheet.avatarPrompt || original);
  const [draft, setDraft] = useState<Preview | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    return () => {
      request.current?.abort();
      dialog?.close();
    };
  }, []);
  async function run(save: boolean) {
    if (request.current || (save && !draft)) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setBusy(save ? "保存中…" : "绘制中…");
    try {
      const res = await fetch("/api/game/saga/" + encodeURIComponent(sagaId) + "/characters/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          name: sheet.name,
          ...(save && draft
            ? {
                adopt: true,
                image: draft.preview,
                version: draft.version,
                stage: draft.stage,
                prompt: draft.prompt,
              }
            : { generate: true, preview: true, prompt: locked ? "" : prompt.trim() }),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw Error(data.error || "绘制失败");
      if (save) {
        onSaved({
          avatarVersion: data.avatarVersion,
          avatarPrompt: data.avatarPrompt,
          gender: data.gender,
          genderInferred: data.genderInferred,
        });
        notifyLedgerChanged("person", sheet.name);
        close();
      } else {
        setDraft(data);
        setPrompt(data.prompt);
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "请求未完成");
    } finally {
      request.current = null;
      setBusy("");
    }
  }
  return (
    <dialog
      aria-label={sheet.name + "的立绘重绘"}
      ref={modal}
      className={styles.modal}
      onCancel={(e) => {
        e.preventDefault();
        if (busy !== "保存中…") close();
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <header>
        <b>{sheet.name} · 重绘立绘</b>
        <button type="button" onClick={close} disabled={busy === "保存中…"} aria-label="关闭重绘">
          ×
        </button>
      </header>
      <div className={styles.compare}>
        <figure>
          {current ? <img alt="原立绘" src={current} /> : <span>暂无立绘</span>}
          <figcaption>当前</figcaption>
        </figure>
        <figure>
          {draft ? <img alt="候选立绘" src={draft.preview} /> : <span>新图会出现在这里</span>}
          <figcaption>候选</figcaption>
        </figure>
      </div>
      {locked ? (
        <p>按当前年龄阶段绘制，使用固定的阶段描述。</p>
      ) : (
        <>
          <label>
            画面提示词 · {prompt.length}/500
            <textarea
              maxLength={500}
              value={prompt}
              disabled={!!busy}
              onChange={(e) => setPrompt(e.target.value)}
            />
          </label>
          <div className={styles.actions}>
            <button type="button" disabled={!!busy} onClick={() => setPrompt(original)}>
              按档案填写
            </button>
            <button
              type="button"
              disabled={!!busy}
              onClick={() =>
                setPrompt(
                  (prompt.includes("竖幅半身像，胸口以上入画")
                    ? prompt.replace("竖幅半身像，胸口以上入画", "竖幅全身立绘，头到脚完整入画")
                    : "竖幅全身立绘，头到脚完整入画。" + prompt
                  ).slice(0, 500),
                )
              }
            >
              全身构图
            </button>
            {sheet.avatarPrompt && (
              <button type="button" disabled={!!busy} onClick={() => setPrompt(sheet.avatarPrompt!)}>
                上次提示词
              </button>
            )}
          </div>
        </>
      )}
      <p>每次预览调用一次绘图服务。采用后更新角色头像，衣柜穿搭单独保留。</p>
      {error && <p role="alert">{error}</p>}
      <div className={styles.actions}>
        <button type="button" disabled={busy === "保存中…"} onClick={close}>
          保留原图
        </button>
        <button
          type="button"
          disabled={!!busy || (!locked && !prompt.trim())}
          onClick={() => void run(false)}
        >
          {busy || (draft ? "重新预览" : "生成预览")}
        </button>
        <button
          type="button"
          className={styles.apply}
          disabled={!!busy || !draft || (!locked && draft.prompt !== prompt.trim())}
          onClick={() => void run(true)}
        >
          采用新图
        </button>
      </div>
    </dialog>
  );
}
