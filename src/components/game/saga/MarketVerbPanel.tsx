"use client";
/**
 * 角色卡里的「还可」小条（v3.67.0 · 后端 LLM 驱动的瞬时交互）
 * - 贴着角色卡内嵌，宽度随抽屉；顶层只露 交流 / 来往 / 恶意 三枚，点哪类才展开哪类。
 * - 点一个动词：服务端当场结算成败与代价，并请模型以「她」的身份回一句台词 + 动作，结果显示在下方；
 *   不用先看内部稿，也不用等一整轮正文。
 * - v3.70.0（斯瑞改版）：赠送已全部合并成「赠送」交互行为，放进「当面互动」的交互按钮里与其他交互并行；
 *   这里不再另设赠送入口（后端通用 verbs 的 gift 仍保留给接口与账本测试）。
 * - 不向玩家展示档位、理由、数值、记忆列表或任何内部稿。
 */
import { useCallback, useEffect, useState } from "react";
import { RoleCardIndex, sheetToRoleCard, type RoleCardData, type RoleCardSheet } from "./RoleCard";

type Props = {
  sessionId: string;
  targetName: string;
  sagaId?: string;
  /** 当前角色卡档案（由互动抽屉载入）；索引打开外部角色卡，档案暂时缺失时作兜底 */
  sheet?: RoleCardSheet;
  onIntent?: (text: string) => void;
  /** 合并进「恶意」页签的攻击联动面板（由 InteractionHub 注入） */
  attackSlot?: React.ReactNode;
  /** 外部点击「⚔ 攻击」按钮时强制切换到「恶意」Tab */
  forceCat?: string;
  forceCatNonce?: number;
};

type VerbOpt = { id: string; label: string; group: string; enabled: boolean; reason?: string; fresh?: boolean; hint: string };
type Reaction = { npcSay?: string; npcBody?: string; say?: string; body?: string; mood?: string; accepted?: boolean };
type Packet = {
  ok: boolean; error?: string; me: string; relationLabel?: string; stageName?: string;
  target: { id: string; name: string; relation?: string; power?: number; trust?: number; money?: number; tell?: string; present?: boolean };
  giftItems?: string[];
  wallet?: { currency: string; amount: number };
  menu: { groups: Array<{ name: string; verbs: VerbOpt[] }>; greyCount: number };
  outcome?: { verb: string; status: string; line: string; intent?: string; reaction?: Reaction | null };
  /** v3.78.0：这一步写进妆阁关系轴时带回的回声（仅真的变了才有） */
  relation?: { changed?: Record<string, number>; note?: string } | null;
};

/** 内嵌条里可点的动词：观察 / 打听 / 赠送 / 触碰 / 邀请 / 偷窃 / 威胁 / 羁留 / 侵犯。 */
export const INLINE_VERBS = ["look", "ask", "gift", "touch", "invite", "steal", "threaten", "detain", "crossline"] as const;
const VERB_LABEL: Record<string, string> = { crossline: "侵犯", gift: "赠送" };
const SUBMIT_LABEL: Record<string, string> = {
  ask: "问", gift: "递过去", touch: "伸手", invite: "开口相邀", steal: "下手", threaten: "把话挑明", detain: "拦下", crossline: "靠近",
};

const STATUS_LABEL: Record<string, string> = { done: "成了", refused: "没成", caught: "被识破", opened: "已顺势", continued: "说上了" };
const AXIS_LABEL: Record<string, string> = { affection: "好感", trust: "信任", desire: "情动", fear: "畏惧" };
function relationWords(changed?: Record<string, number>): string {
  if (!changed) return "";
  return ["affection", "trust", "desire", "fear"]
    .filter((k) => Number(changed[k] || 0) !== 0)
    .map((k) => `${AXIS_LABEL[k]}${Number(changed[k]) > 0 ? " ↑" : " ↓"}`)
    .join("、");
}
const CAT_ORDER = ["交流", "行动", "极端"] as const;
const CAT_LABEL: Record<string, string> = { "交流": "交流", "行动": "来往", "极端": "恶意" };
const FALLBACK_ACTION: VerbOpt[] = [
  { id: "touch", label: "触碰", group: "行动", enabled: true, hint: "试探性地伸手碰一下；人前可能被避开。" },
  { id: "invite", label: "邀请", group: "行动", enabled: true, hint: "邀对方换个清静处说话。" },
];
const FALLBACK_EXTREME: VerbOpt[] = [
  { id: "steal", label: "偷窃", group: "极端", enabled: false, reason: "时机未到", hint: "" },
  { id: "threaten", label: "威胁", group: "极端", enabled: false, reason: "时机未到", hint: "" },
  { id: "detain", label: "羁留", group: "极端", enabled: false, reason: "时机未到", hint: "" },
  { id: "crossline", label: "侵犯", group: "极端", enabled: false, reason: "时机未到", hint: "" },
];

export function MarketVerbPanel({ sessionId, targetName, sagaId, sheet, onIntent, attackSlot, forceCat, forceCatNonce }: Props) {
  const [packet, setPacket] = useState<Packet | null>(null);
  const [err, setErr] = useState("");
  const [actErr, setActErr] = useState("");
  const [busy, setBusy] = useState("");
  const [openCat, setOpenCat] = useState<string>("交流");
  const [picked, setPicked] = useState<VerbOpt | null>(null);
  const [words, setWords] = useState("");
  const [freeText, setFreeText] = useState("");

  useEffect(() => {
    if (forceCat) setOpenCat(forceCat);
  }, [forceCat, forceCatNonce]);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/verbs?sessionId=${encodeURIComponent(sessionId)}&target=${encodeURIComponent(targetName)}`, { cache: "no-store" }).then((x) => x.json());
      if (r?.ok) { setPacket(r); setErr(""); } else setErr(String(r?.error || "这一步没取到"));
    } catch { setErr("这一步没取到——稍后再试"); }
  }, [sessionId, targetName]);

  useEffect(() => {
    setPacket(null); setOpenCat("交流"); setErr(""); setActErr(""); setPicked(null); setWords("");
    void load();
  }, [load]);

  const verbsFor = useCallback((name: string): VerbOpt[] => {
    const g = packet?.ok ? packet.menu.groups.find((x) => x.name === name) : undefined;
    // 赠送不在这里出现：它只作为「当面互动」交互按钮行里的「赠送」一枚，与说话/切磋/杀死/交易并行
    const list = g ? g.verbs.filter((v) => v.id !== "gift" && (INLINE_VERBS as readonly string[]).includes(v.id)) : [];
    if (list.length > 0) return list;
    if (name === "行动") return FALLBACK_ACTION;
    if (name === "极端") return FALLBACK_EXTREME;
    return [];
  }, [packet]);

  const submit = async (v: VerbOpt, withWords: boolean) => {
    if (!v.enabled || busy) return;
    setBusy(v.id); setActErr("");
    try {
      const payload: Record<string, unknown> = { sessionId, target: targetName, verb: v.id };
      if (withWords && words.trim()) payload.words = words.trim();
      const r = await fetch("/api/game/world/verbs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).then((x) => x.json());
      if (r?.ok) {
        setPacket(r); setErr(""); setPicked(null); setWords("");
      } else setActErr(String(r?.error || "这一步没走通"));
    } catch { setActErr("这一步没走通——再试一次"); } finally { setBusy(""); }
  };

  const pick = (v: VerbOpt) => {
    if (!v.enabled || busy) return;
    setActErr("");
    if (v.id === "look") { void submit(v, false); return; }
    setPicked(v); setWords("");
  };

  const outcome = packet?.outcome;
  const rx = outcome?.reaction || null;
  const say = rx?.npcSay || rx?.say || "";
  const body = rx?.npcBody || rx?.body || "";
  const relation = packet?.target?.relation || packet?.relationLabel || "";
  const activeVerbs = openCat ? verbsFor(openCat) : [];
  const roleCard: RoleCardData = sheetToRoleCard(targetName, sheet || null, {
    name: targetName,
    relation: relation || undefined,
    power: packet?.target?.power,
    trust: packet?.target?.trust,
  });
  if (!roleCard.personality && packet?.target?.tell) roleCard.personality = packet.target.tell;

  return (
    <section className="mv-panel mv-inline mvi" aria-label={`与${targetName}来往的补充方式`}>
      <div className="mvi-top">
        <div className="mvi-who">
          <RoleCardIndex card={roleCard} sagaId={sagaId} fallbackSheet={sheet || null} size={30} showSub={false} />
          {relation && relation !== "未识" && <span className="mvi-rel">{relation}</span>}
        </div>
        <span className="mvi-addon">点一下，对方当场回应</span>
      </div>

      {(err || actErr) && <p className="mvi-err" role="alert">{actErr || err}</p>}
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
                onClick={() => { setOpenCat((v) => (v === c ? "" : c)); setPicked(null); setActErr(""); }}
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
                      className={`mvi-chip${v.id === "crossline" ? " mvi-chip-dread" : ""}${v.enabled ? "" : " is-grey"}${v.fresh ? " is-fresh" : ""}${picked?.id === v.id ? " is-picked" : ""}`}
                      disabled={!v.enabled || !!busy}
                      aria-pressed={picked?.id === v.id}
                      title={v.enabled ? v.hint : (v.reason || v.hint)}
                      onClick={() => pick(v)}
                    >
                      <span>{v.enabled && busy === v.id ? "……" : lab}</span>
                      {!v.enabled && v.reason && v.reason !== "时机未到" && <small>{v.reason}</small>}
                    </button>
                  );
                })}
              </div>

              {openCat === "极端" && attackSlot}

              {onIntent && (
                <div className="mt-2 flex items-center gap-1.5 border-t border-dashed border-[#d8c8b0] pt-1.5">
                  <input
                    type="text"
                    className="mvi-input flex-1 text-[11.5px]"
                    aria-label={`自由${CAT_LABEL[openCat] || "互动"}输入`}
                    placeholder={`自由${CAT_LABEL[openCat] || "互动"}：写一句想对${targetName}做的事`}
                    value={freeText}
                    onChange={(e) => setFreeText(e.target.value)}
                  />
                  <button
                    type="button"
                    className="mvi-send shrink-0"
                    disabled={!freeText.trim()}
                    onClick={() => {
                      const txt = freeText.trim();
                      if (!txt) return;
                      onIntent(`我对${targetName}：${txt}`);
                      setFreeText("");
                    }}
                  >
                    推演
                  </button>
                </div>
              )}

              {picked && (
                <div className="mvi-act" aria-label={`${picked.label}${targetName}`}>
                  <textarea
                    className="mvi-input mvi-words"
                    aria-label={`对${targetName}说什么`}
                    placeholder={picked.id === "ask" ? "想打听什么（可不写）" : "想说什么（可不写）"}
                    value={words}
                    maxLength={200}
                    onChange={(e) => setWords(e.target.value)}
                  />
                  <div className="mvi-actions">
                    <button type="button" className="mvi-send" disabled={!!busy} onClick={() => void submit(picked, true)}>
                      {busy === picked.id ? "……" : (SUBMIT_LABEL[picked.id] || "动手")}
                    </button>
                    <button type="button" className="mvi-cancel" disabled={!!busy} onClick={() => { setPicked(null); setActErr(""); }}>算了</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {outcome && (
            <div className={`mvi-outcome mvi-st-${outcome.status}`} role="status">
              <b>{rx?.mood || STATUS_LABEL[outcome.status] || outcome.status}</b>
              {rx ? (
                <>
                  {say && <p className="mvi-say">“{say}”</p>}
                  {body && <p className="mvi-body">{body}</p>}
                </>
              ) : (
                <p>{outcome.line}</p>
              )}
              {outcome.verb === "gift" && (
                <p className="mvi-note">{rx?.accepted === false || outcome.status === "refused" ? "她没收——东西和灵石都还在你手里。" : "礼收下了。"}</p>
              )}
              {packet.relation?.note && relationWords(packet.relation.changed) && (
                <p className="mvi-note mvi-rel-echo">妆阁记下：{relationWords(packet.relation.changed)}——{packet.relation.note}</p>
              )}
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
