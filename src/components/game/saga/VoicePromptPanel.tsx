"use client";

/**
 * 说话方式 / 叙事语气设置（2026-11-21）
 * 用户原话：「说话方式等提示词可给玩家自定义（默认是我们的默认提示词+那个人的人设-人设可以编写）」
 *
 * 这一扇窗只做两件事：
 *   ① 写全局的 voicePrompt（留空＝用默认）；
 *   ② 让玩家看见「实际生效的骨架」——默认规则 + 人设（从人物卡读）+ 他写的那段，
 *      不黑箱。人设在人物卡里改，这里只提示去哪改。
 */
import { useEffect, useState } from "react";
import { FloatingLayer } from "@/components/ui/floating-layer";
import { PromptStudioPanel } from "./PromptStudioPanel";
import {
  DEFAULT_CHAT_VOICE_RULES, buildPersonaBlock,
} from "@/core/game/role-voice";

interface Props {
  open: boolean;
  sessionId: string;
  sagaId?: string;
  sheets?: Record<string, any>;
  /** 内嵌到「行装」抽屉页签时为 true（不渲染外层遮罩与固定抽屉壳） */
  embedded?: boolean;
  onClose: () => void;
}

export function VoicePromptPanel({ open, sessionId, sagaId, sheets: sheetsProp, embedded = false, onClose }: Props) {
  const [text, setText] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const [localSheets, setLocalSheets] = useState<Record<string, any>>({});
  /** v3.54.0：提示词工坊并入「语气」——点一下就在这扇窗里换成固化提示词界面 */
  const [studio, setStudio] = useState(false);

  useEffect(() => {
    if (!open || !sessionId) return;
    let alive = true;
    fetch(`/api/game/extensions?sessionId=${encodeURIComponent(sessionId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!alive || !d?.ok) return;
        const v = String(d.extensions?.voicePrompt || "");
        setText(v);
        setSaved(v);
      })
      .catch(() => {});
    if (sagaId) {
      fetch(`/api/game/saga/${encodeURIComponent(sagaId)}/characters`)
        .then((r) => r.json())
        .then((d) => { if (alive && d?.ok) setLocalSheets(d.sheets || {}); })
        .catch(() => {});
    }
    return () => { alive = false; };
  }, [open, sessionId, sagaId]);

  if (!open) return null;
  if (studio && sessionId) return <PromptStudioPanel sessionId={sessionId} onClose={() => setStudio(false)} />;

  const save = async () => {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/game/extensions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, op: "setVoicePrompt", text }),
      });
      const d = await res.json().catch(() => null);
      if (!d?.ok) { setMsg(d?.error || "没存上"); return; }
      setSaved(text);
      setMsg(text.trim() ? "存下了。往后聊天、群聊、正文都按这个来。" : "清空了，回到默认说话方式。");
    } finally {
      setBusy(false);
    }
  };

  const sheets = sheetsProp && Object.keys(sheetsProp).length ? sheetsProp : localSheets;
  const names = Object.keys(sheets || {}).slice(0, 8);
  const preview = [
    "【我们默认的说话规则】",
    DEFAULT_CHAT_VOICE_RULES,
    ...(names.length ? ["", "【各人的人设（在人物卡里改）】", ...names.map((n) => buildPersonaBlock({
      name: n,
      role: sheets?.[n]?.role,
      title: sheets?.[n]?.title,
      personality: sheets?.[n]?.personality,
      speech: sheets?.[n]?.speech,
      background: sheets?.[n]?.background,
      abilities: sheets?.[n]?.abilities,
      mood: sheets?.[n]?.status?.mood,
    }))] : []),
    ...(saved.trim() ? ["", "【你加的（最高优先级）】", saved.trim()] : []),
  ].join("\n");

  const inner = (
    <>
      <div className="zc-head" style={embedded ? { padding: "0 0 10px", borderBottom: "1px solid var(--nv-border-2)", marginBottom: 12 } : undefined}>
        <h3 style={{ margin: 0, fontSize: 14 }}>语气 · 说话方式</h3>
        <button
          type="button"
          className="vp-studio-btn"
          data-open-studio="1"
          onClick={() => setStudio(true)}
          title="提示词工坊：改画像 / 全身玩法 / 赠银 / 攻击的固化提示词，保存即生效"
          style={{ marginLeft: "auto", marginRight: embedded ? 0 : 10, fontSize: 12, padding: "4px 10px", borderRadius: 999, border: "1px solid var(--nv-border-2)", background: "var(--nv-surface-2)", cursor: "pointer" }}
        >📝 提示词工坊（固化提示词）</button>
        {!embedded && (
          <button onClick={onClose} aria-label="关闭" style={{ background: "none", border: 0, cursor: "pointer", fontSize: 14 }}>✕</button>
        )}
      </div>
      <div className={embedded ? "space-y-2" : "zm-drawer-body"} style={embedded ? undefined : { padding: 16, overflowY: "auto" }}>
        <p style={{ fontSize: 11, lineHeight: 1.7, color: "var(--nv-text-secondary)", margin: "0 0 10px" }}>
          默认＝我们的说话规则 ＋ 那个人的人设。你在下面写的，追加在最后、优先级最高；留空就完全用默认。
          每个人自己的「说话方式」在<b>人物卡 → 编辑</b>里改，聊天和正文都会按它演。
        </p>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          maxLength={1200}
          placeholder={"如：\n所有人说话都短，别超过两句\n古风场合不要用现代词\n他不主动提自己的身世"}
          style={{
            width: "100%", resize: "vertical", padding: 10,
            border: "1px solid var(--nv-border-2)", background: "var(--nv-surface-2)",
            color: "var(--nv-text-primary)", fontSize: 12, lineHeight: 1.7,
          }}
        />
        <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
          <button
            onClick={() => void save()}
            disabled={busy || text === saved}
            style={{
              padding: "6px 16px", fontSize: 12, cursor: "pointer",
              background: "var(--zm-zhu, #9B3A2C)", color: "#EFE6D3", border: 0,
            }}
          >{busy ? "存中…" : "保存"}</button>
          {text !== saved && (
            <button onClick={() => setText(saved)} style={{ fontSize: 11, color: "var(--nv-text-tertiary)" }}>撤销改动</button>
          )}
          {msg && <span style={{ fontSize: 11, color: "var(--nv-text-secondary)" }}>{msg}</span>}
        </div>

        <div style={{ marginTop: 18 }}>
          <h4 style={{ fontSize: 12, margin: "0 0 6px", color: "var(--nv-text-secondary)" }}>实际生效的提示词骨架</h4>
          <pre style={{
            whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 10.5, lineHeight: 1.6,
            color: "var(--nv-text-secondary)", background: "var(--nv-surface-2)",
            border: "1px solid var(--nv-border-2)", padding: 10, maxHeight: 260, overflowY: "auto", margin: 0,
          }}>{preview}</pre>
        </div>
      </div>
    </>
  );

  if (embedded) return <div>{inner}</div>;

  return (
    <FloatingLayer>
      <div className="zm-mask" onClick={onClose} />
      <div className="zm-drawer right" style={{ width: "min(520px, 92vw)" }}>
        {inner}
      </div>
    </FloatingLayer>
  );
}
