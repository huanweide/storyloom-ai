"use client";
/**
 * 角色卡里的「还可」小条（v3.67.0 · 后端 LLM 驱动的瞬时交互）
 * - 贴着角色卡内嵌，宽度随抽屉；顶层只露 交流 / 来往 / 恶意 三枚，点哪类才展开哪类。
 * - 点一个动词：服务端当场结算成败与代价，并请模型以「她」的身份回一句台词 + 动作，结果显示在下方；
 *   不用先看内部稿，也不用等一整轮正文。
 * - 「赠送」就是赠礼：可挑行囊里的一件东西、垫些灵石，或两样一起，还能附一句人话；她收下才扣，推回来分文不取。
 * - 不向玩家展示档位、理由、数值、记忆列表或任何内部稿。
 */
import { useCallback, useEffect, useState } from "react";

type Props = {
  sessionId: string;
  targetName: string;
  onIntent?: (text: string) => void;
};

type VerbOpt = { id: string; label: string; group: string; enabled: boolean; reason?: string; fresh?: boolean; hint: string };
type Reaction = { npcSay?: string; npcBody?: string; say?: string; body?: string; mood?: string; accepted?: boolean };
type Packet = {
  ok: boolean; error?: string; me: string; relationLabel?: string; target: { id: string; name: string; relation?: string };
  giftItems?: string[];
  wallet?: { currency: string; amount: number };
  menu: { groups: Array<{ name: string; verbs: VerbOpt[] }>; greyCount: number };
  outcome?: { verb: string; status: string; line: string; intent?: string; reaction?: Reaction | null };
};

/** 内嵌条里可点的动词：观察 / 打听 / 赠送 / 触碰 / 邀请 / 偷窃 / 威胁 / 羁留 / 侵犯。 */
export const INLINE_VERBS = ["look", "ask", "gift", "touch", "invite", "steal", "threaten", "detain", "crossline"] as const;
const VERB_LABEL: Record<string, string> = { crossline: "侵犯", gift: "赠送" };
const SUBMIT_LABEL: Record<string, string> = {
  ask: "问", gift: "递过去", touch: "伸手", invite: "开口相邀", steal: "下手", threaten: "把话挑明", detain: "拦下", crossline: "靠近",
};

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
  const [actErr, setActErr] = useState("");
  const [busy, setBusy] = useState("");
  const [openCat, setOpenCat] = useState<string>("交流");
  const [picked, setPicked] = useState<VerbOpt | null>(null);
  const [words, setWords] = useState("");
  const [itemName, setItemName] = useState("");
  const [money, setMoney] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/verbs?sessionId=${encodeURIComponent(sessionId)}&target=${encodeURIComponent(targetName)}`, { cache: "no-store" }).then((x) => x.json());
      if (r?.ok) { setPacket(r); setErr(""); } else setErr(String(r?.error || "这一步没取到"));
    } catch { setErr("这一步没取到——稍后再试"); }
  }, [sessionId, targetName]);

  useEffect(() => {
    setPacket(null); setOpenCat("交流"); setErr(""); setActErr(""); setPicked(null); setWords(""); setItemName(""); setMoney("");
    void load();
  }, [load]);

  const verbsFor = useCallback((name: string): VerbOpt[] => {
    const g = packet?.ok ? packet.menu.groups.find((x) => x.name === name) : undefined;
    if (g) return g.verbs.filter((v) => (INLINE_VERBS as readonly string[]).includes(v.id));
    return name === "极端" ? FALLBACK_EXTREME : [];
  }, [packet]);

  const submit = async (v: VerbOpt, withWords: boolean) => {
    if (!v.enabled || busy) return;
    setBusy(v.id); setActErr("");
    try {
      const payload: Record<string, unknown> = { sessionId, target: targetName, verb: v.id };
      if (withWords && words.trim()) payload.words = words.trim();
      if (v.id === "gift") {
        if (itemName) payload.itemName = itemName;
        if (money && Number(money) > 0) payload.money = Number(money);
      }
      const r = await fetch("/api/game/world/verbs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).then((x) => x.json());
      if (r?.ok) {
        setPacket(r); setErr(""); setPicked(null); setWords(""); setMoney(""); setItemName("");
      } else setActErr(String(r?.error || "这一步没走通"));
    } catch { setActErr("这一步没走通——再试一次"); } finally { setBusy(""); }
  };

  const pick = (v: VerbOpt) => {
    if (!v.enabled || busy) return;
    setActErr("");
    if (v.id === "look") { void submit(v, false); return; }
    setPicked(v); setWords(""); setItemName(""); setMoney("");
  };

  const outcome = packet?.outcome;
  const rx = outcome?.reaction || null;
  const say = rx?.npcSay || rx?.say || "";
  const body = rx?.npcBody || rx?.body || "";
  const relation = packet?.target?.relation || packet?.relationLabel || "";
  const activeVerbs = openCat ? verbsFor(openCat) : [];
  const giftItems = packet?.giftItems || [];
  const wallet = packet?.wallet || { currency: "灵石", amount: 0 };
  const moneyNum = Number(money) || 0;
  const giftReady = !!itemName || (moneyNum > 0 && moneyNum <= wallet.amount);

  return (
    <section className="mv-panel mv-inline mvi" aria-label={`与${targetName}来往的补充方式`}>
      <div className="mvi-top">
        <div className="mvi-who">
          <b>{targetName}</b>
          {relation && relation !== "未识" && <span className="mvi-rel">{relation}</span>}
        </div>
        <span className="mvi-addon">点一下，她当场回应</span>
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

              {picked && picked.id === "gift" && (
                <div className="mvi-act" aria-label={`赠送${targetName}`}>
                  <p className="mvi-acttitle">挑一样递给{targetName}</p>
                  {giftItems.length > 0 ? (
                    <div className="mvi-picks" role="group" aria-label="从行囊里挑一样">
                      {giftItems.map((name) => (
                        <button
                          key={name}
                          type="button"
                          className={`mvi-pick${itemName === name ? " is-on" : ""}`}
                          aria-pressed={itemName === name}
                          onClick={() => setItemName((cur) => (cur === name ? "" : name))}
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="mvi-actnote">行囊里没有可送的物件，添些灵石也行。</p>
                  )}
                  <div className="mvi-moneyrow">
                    <label className="mvi-lab" htmlFor="mvi-gift-money">或添些灵石</label>
                    <input
                      id="mvi-gift-money"
                      className="mvi-input mvi-money"
                      aria-label="添些灵石"
                      placeholder={`钱囊 ${wallet.amount}`}
                      inputMode="numeric"
                      value={money}
                      onChange={(e) => setMoney(e.target.value.replace(/[^\d]/g, "").slice(0, 7))}
                    />
                    <span className="mvi-coin">{wallet.currency}</span>
                    {moneyNum > wallet.amount && <small className="mvi-warn" role="alert">钱囊里没有这么多。</small>}
                  </div>
                  <textarea
                    className="mvi-input mvi-words"
                    aria-label="赠送时说的话"
                    placeholder="递过去时想说点什么（可以不写）"
                    value={words}
                    maxLength={200}
                    onChange={(e) => setWords(e.target.value)}
                  />
                  <div className="mvi-actions">
                    <button type="button" className="mvi-send" disabled={!!busy || !giftReady} onClick={() => void submit(picked, true)}>
                      {busy === "gift" ? "递过去中……" : "递过去"}
                    </button>
                    <button type="button" className="mvi-cancel" disabled={!!busy} onClick={() => { setPicked(null); setActErr(""); }}>先不送</button>
                  </div>
                </div>
              )}

              {picked && picked.id !== "gift" && (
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
