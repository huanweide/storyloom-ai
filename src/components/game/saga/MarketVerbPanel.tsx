"use client";
/**
 * 角色卡里的「还可」小条（v3.65.0）
 * - 只是原有当面互动（说话 / 切磋 / 杀死 / 赠送 / 交易）的补充，不替代它们、不重复它们：
 *   说话、赠送已有整套页签，这里就只留 观察 / 打听 / 触碰 / 邀请 / 偷窃 / 威胁 / 羁留 / 侵犯。
 * - 贴着角色卡内嵌，宽度随抽屉；顶层只露 交流 / 来往 / 恶意 三枚，点哪类才展开哪类。
 * - 不向玩家展示档位、理由、数值、记忆列表或任何内部稿；只留一句自然的结果。
 */
import { useCallback, useEffect, useState } from "react";

type Props = {
  sessionId: string;
  targetName: string;
  onIntent?: (text: string) => void;
};

type VerbOpt = { id: string; label: string; group: string; enabled: boolean; reason?: string; fresh?: boolean; hint: string };
type Packet = {
  ok: boolean; error?: string; me: string; relationLabel?: string; target: { id: string; name: string; relation?: string };
  giftItems?: string[];
  menu: { groups: Array<{ name: string; verbs: VerbOpt[] }>; greyCount: number };
  outcome?: { verb: string; status: string; line: string; intent?: string };
};

/** 精挑细选的补充项：与旧页签重复的「交谈 / 赠予」不再放进来，「离开」也不算互动。 */
export const INLINE_VERBS = ["look", "ask", "touch", "invite", "steal", "threaten", "detain", "crossline"] as const;
const VERB_LABEL: Record<string, string> = { crossline: "侵犯" };

const STATUS_LABEL: Record<string, string> = { done: "成了", refused: "没成", caught: "被识破", opened: "已顺势", continued: "说上了" };
const CAT_ORDER = ["交流", "行动", "极端"] as const;
const CAT_LABEL: Record<string, string> = { "交流": "交流", "行动": "来往", "极端": "恶意" };
const FALLBACK_EXTREME: VerbOpt[] = [
  { id: "steal", label: "偷窃", group: "极端", enabled: false, reason: "时机未到", hint: "" },
  { id: "threaten", label: "威胁", group: "极端", enabled: false, reason: "时机未到", hint: "" },
  { id: "detain", label: "羁留", group: "极端", enabled: false, reason: "时机未到", hint: "" },
  { id: "crossline", label: "侵犯", group: "极端", enabled: false, reason: "时机未到", hint: "" },
];

export function MarketVerbPanel({ sessionId, targetName, onIntent }: Props) {
  const [packet, setPacket] = useState<Packet | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [openCat, setOpenCat] = useState<string>("交流");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/verbs?sessionId=${encodeURIComponent(sessionId)}&target=${encodeURIComponent(targetName)}`, { cache: "no-store" }).then((x) => x.json());
      if (r?.ok) { setPacket(r); setErr(""); } else setErr(String(r?.error || "这一步没取到"));
    } catch { setErr("这一步没取到——稍后再试"); }
  }, [sessionId, targetName]);

  useEffect(() => { setPacket(null); setOpenCat("交流"); setErr(""); void load(); }, [load]);

  const verbsFor = useCallback((name: string): VerbOpt[] => {
    const g = packet?.ok ? packet.menu.groups.find((x) => x.name === name) : undefined;
    if (g) return g.verbs.filter((v) => (INLINE_VERBS as readonly string[]).includes(v.id));
    return name === "极端" ? FALLBACK_EXTREME : [];
  }, [packet]);

  const act = async (v: VerbOpt) => {
    if (!v.enabled || busy) return;
    setBusy(v.id);
    try {
      const r = await fetch("/api/game/world/verbs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, target: targetName, verb: v.id }) }).then((x) => x.json());
      if (r?.ok) { setPacket(r); setErr(""); } else setErr(String(r?.error || "这一步没走通"));
    } catch { setErr("这一步没走通——再试一次"); } finally { setBusy(""); }
  };

  const outcome = packet?.outcome;
  const relation = packet?.target?.relation || packet?.relationLabel || "";
  const activeVerbs = openCat ? verbsFor(openCat) : [];

  return (
    <section className="mv-panel mv-inline mvi" aria-label={`与${targetName}来往的补充方式`}>
      <div className="mvi-top">
        <div className="mvi-who">
          <b>{targetName}</b>
          {relation && relation !== "未识" && <span className="mvi-rel">{relation}</span>}
        </div>
        <span className="mvi-addon">原有互动之外的几样</span>
      </div>

      {err && <p className="mvi-err" role="alert">{err}</p>}
      {!packet && !err && <p className="mvi-dim">……</p>}
      {packet?.ok && (
        <>
          <div className="mvi-catbar" role="tablist" aria-label="还可怎样来往">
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
          </div>

          {openCat && (
            <div className="mvi-drawer" role="tabpanel">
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
