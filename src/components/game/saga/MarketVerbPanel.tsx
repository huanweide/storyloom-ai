"use client";
/**
 * 三栏互动主面板（交流 / 来往 / 恶意）
 * - 顶层固定三枚页签：交流 / 来往 / 恶意。
 * - 交流：观察、打听、当面交谈（语气 + 地点 + 一句话交正文推演）。
 * - 来往：抚摸（可联动下方人偶部位）、邀请、交易（封装 TradeBoard 双背包）、赠送（物品/灵石，直调服务端即时回话结算）。
 * - 恶意：攻击（展开部位攻击联动人偶）、偷窃、威胁、羁留、侵犯。
 * - 严格保持界面克制，不露内部数值、规则说明或开发术语。
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { RoleCardIndex, sheetToRoleCard, type RoleCardData, type RoleCardSheet } from "./RoleCard";
import { BarterDesk } from "./BarterDesk";
import { TidingsDesk } from "./TidingsDesk";
import { TradeBoard } from "./TradeBoard";
import { buildSpeechIntent } from "@/core/game/body-intent";
import { buildSocialIntent } from "@/core/game/social-intent";
import { isSelfOwner, type BagItemLike } from "@/core/game/trade-bag";

type Props = {
  sessionId: string;
  targetName: string;
  sagaId?: string;
  actorName?: string;
  near?: boolean;
  townPeer?: boolean;
  shadowSlot?: (mode:"act"|"return")=>React.ReactNode;
  items?: string[];
  bag?: BagItemLike[];
  places?: string[];
  placeLabel?: string;
  timeLabel?: string;
  /** 下方 3D / 平面人偶当前选中的部位名（联动「抚摸」） */
  selectedZoneLabel?: string;
  disabled?: boolean;
  /** 当前角色卡档案（由互动抽屉载入）；索引打开外部角色卡 */
  sheet?: RoleCardSheet;
  onIntent?: (text: string) => void;
  onOpenRemote?: () => void;
  /** 结算成功（如赠送扣款）后通知外层刷新 */
  onChanged?: () => void;
  /** 合并进「恶意」页签的攻击联动面板（由 InteractionHub 注入） */
  attackSlot?: React.ReactNode;
  /** 外部点击「攻击」按钮时强制切换到「恶意」Tab */
  forceCat?: string;
  forceCatNonce?: number;
};

type VerbOpt = { id: string; label: string; group: string; enabled: boolean; reason?: string; fresh?: boolean; hint: string };
type Reaction = { npcSay?: string; npcBody?: string; say?: string; body?: string; mood?: string; accepted?: boolean };
type Packet = {
  ok: boolean; error?: string; me: string; relationLabel?: string; stageName?: string;
  target: { id: string; name: string; relation?: string; power?: number; trust?: number; money?: number; tell?: string; present?: boolean };
  giftItems?: string[];
  giftRev?: number;
  wallet?: { currency: string; amount: number };
  menu: { groups: Array<{ name: string; verbs: VerbOpt[] }>; greyCount: number };
  outcome?: { verb: string; status: string; line: string; intent?: string; reaction?: Reaction | null };
  relation?: { changed?: Record<string, number>; note?: string } | null;
};

/** 后端可点的补充动词：观察 / 打听 / 抚摸 / 邀请 / 偷窃 / 威胁 / 羁留 / 侵犯。 */
export const INLINE_VERBS = ["look", "ask", "gift", "touch", "invite", "steal", "threaten", "detain", "crossline"] as const;
const VERB_LABEL: Record<string, string> = {
  touch: "抚摸",
  crossline: "侵犯",
  gift: "赠送",
};
const SUBMIT_LABEL: Record<string, string> = {
  ask: "开口问",
  gift: "递过去",
  touch: "伸手抚摸",
  invite: "开口相邀",
  steal: "下手",
  threaten: "把话挑明",
  detain: "拦下",
  crossline: "靠近",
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
const TONES = ["轻声", "认真", "试探", "玩笑", "低语", "直白"] as const;

const FALLBACK_ACTION: VerbOpt[] = [
  { id: "touch", label: "抚摸", group: "行动", enabled: true, hint: "轻抚对方" },
  { id: "invite", label: "邀请", group: "行动", enabled: true, hint: "邀对方换处说话" },
];
const FALLBACK_EXTREME: VerbOpt[] = [
  { id: "steal", label: "偷窃", group: "极端", enabled: false, reason: "时机未到", hint: "" },
  { id: "threaten", label: "威胁", group: "极端", enabled: false, reason: "时机未到", hint: "" },
  { id: "detain", label: "羁留", group: "极端", enabled: false, reason: "时机未到", hint: "" },
  { id: "crossline", label: "侵犯", group: "极端", enabled: false, reason: "时机未到", hint: "" },
];

type SubMode = "" | "ask" | "talk" | "trade" | "gift" | "attack";

export function MarketVerbPanel({
  sessionId,
  targetName,
  sagaId,
  actorName = "",
  near = true,
  townPeer = false,
  shadowSlot,
  items = [],
  bag,
  places = [],
  placeLabel = "",
  timeLabel = "",
  selectedZoneLabel = "",
  disabled = false,
  sheet,
  onIntent,
  onOpenRemote,
  onChanged,
  attackSlot,
  forceCat,
  forceCatNonce,
}: Props) {
  const [packet, setPacket] = useState<Packet | null>(null);
  const [err, setErr] = useState("");
  const [actErr, setActErr] = useState("");
  const [busy, setBusy] = useState("");
  const [openCat, setOpenCat] = useState<string>("交流");
  const [subMode, setSubMode] = useState<SubMode>("");
  const [picked, setPicked] = useState<VerbOpt | null>(null);
  const [words, setWords] = useState("");
  const [freeText, setFreeText] = useState("");

  // 交流 · 当面交谈
  const [sayText, setSayText] = useState("");
  const [sayTone, setSayTone] = useState("");
  const [sayPlace, setSayPlace] = useState("");
  const [saySent, setSaySent] = useState("");

  // 来往 · 交易（双背包）
  const [give, setGive] = useState<string[]>([]);
  const [want, setWant] = useState<string[]>([]);
  const [tradeNote, setTradeNote] = useState("");
  const [tradeTerms, setTradeTerms] = useState("");

  // 来往 · 赠送（直调服务端 /api/game/world/verbs）
  const [giftItem, setGiftItem] = useState("");
  const [giftMoney, setGiftMoney] = useState("");
  const [giftWords, setGiftWords] = useState("");

  useEffect(() => {
    if (!forceCat) return;
    setOpenCat(forceCat);
    setPicked(null);
    setActErr("");
    if (forceCat === "极端" && attackSlot) setSubMode("attack");
  }, [forceCat, forceCatNonce, attackSlot]);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/verbs?sessionId=${encodeURIComponent(sessionId)}&target=${encodeURIComponent(targetName)}`, { cache: "no-store" }).then((x) => x.json());
      if (r?.ok) { setPacket(r); setErr(""); } else setErr(String(r?.error || "暂时取不到来往选项"));
    } catch { setErr("暂时取不到来往选项"); }
  }, [sessionId, targetName]);

  useEffect(() => {
    setPacket(null);
    setOpenCat("交流");
    setSubMode("");
    setErr("");
    setActErr("");
    setPicked(null);
    setWords("");
    setSayText("");
    setSayTone("");
    setSayPlace("");
    setSaySent("");
    setGive([]);
    setWant([]);
    setTradeNote("");
    setTradeTerms("");
    setGiftItem("");
    setGiftMoney("");
    setGiftWords("");
    void load();
  }, [load]);

  const verbsFor = useCallback((name: string): VerbOpt[] => {
    const g = packet?.ok ? packet.menu.groups.find((x) => x.name === name) : undefined;
    const list = g ? g.verbs.filter((v) => v.id !== "gift" && (INLINE_VERBS as readonly string[]).includes(v.id)) : [];
    if (list.length > 0) return list;
    if (name === "行动") return FALLBACK_ACTION;
    if (name === "极端") return FALLBACK_EXTREME;
    return [];
  }, [packet]);

  const submitVerb = async (v: VerbOpt, withWords: boolean, overrideWords?: string) => {
    if (!v.enabled || busy) return;
    setBusy(v.id); setActErr("");
    try {
      const payload: Record<string, unknown> = { sessionId, target: targetName, verb: v.id };
      const finalWords = (overrideWords ?? (withWords ? words : "")).trim();
      if (finalWords) payload.words = finalWords;
      const r = await fetch("/api/game/world/verbs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).then((x) => x.json());
      if (r?.ok) {
        setPacket(r); setErr(""); setPicked(null); setWords("");
        onChanged?.();
      } else setActErr(String(r?.error || "这一步没走通"));
    } catch { setActErr("这一步没走通"); } finally { setBusy(""); }
  };

  const submitGift = async () => {
    if (busy || !isPresent) return;
    const moneyNum = Number(giftMoney.trim() || 0);
    if (!giftItem && (!Number.isFinite(moneyNum) || moneyNum <= 0)) {
      setActErr("选一件物品或填点数目");
      return;
    }
    setBusy("gift"); setActErr("");
    try {
      const payload: Record<string, unknown> = { sessionId, target: targetName, verb: "gift", giftRev:packet?.giftRev };
      if (giftItem) payload.itemName = giftItem;
      if (Number.isFinite(moneyNum) && moneyNum > 0) payload.money = Math.floor(moneyNum);
      if (giftWords.trim()) payload.words = giftWords.trim();
      const r = await fetch("/api/game/world/verbs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).then((x) => x.json());
      if (r?.ok) {
        setPacket(r);
        setErr("");
        setGiftItem("");
        setGiftMoney("");
        setGiftWords("");
        setSubMode("");
        onChanged?.();
      } else {
        if (r?.refresh) { setGiftItem("");setGiftMoney("");setGiftWords("");await load(); }
        setActErr(String(r?.error || "礼物没递成"));
      }
    } catch {
      setActErr("礼物没递成");
    } finally {
      setBusy("");
    }
  };

  const pickVerb = (v: VerbOpt) => {
    if (!v.enabled || busy) return;
    setActErr("");
    setSubMode("");
    if (v.id === "look") { void submitVerb(v, false); return; }
    setPicked((cur) => (cur?.id === v.id ? null : v));
    setWords("");
  };

  const toggleSub = (mode: SubMode) => {
    setActErr("");
    setPicked(null);
    setSaySent("");
    setSubMode((cur) => (cur === mode ? "" : mode));
  };

  const selfName = (actorName || packet?.me || "我").trim();
  const isPresent = townPeer || (packet?.target?.present !== undefined ? !!packet.target.present : near);
  const wallet = packet?.wallet;
  const currency = wallet?.currency || "灵石";
  const walletAmount = wallet?.amount ?? 0;

  const tradeBags = useMemo(() => {
    const full: BagItemLike[] = Array.isArray(bag) && bag.length > 0
      ? bag
      : items.filter(Boolean).map((name) => ({ name }));
    const mine = full.filter((it) => it && it.name && isSelfOwner(it.owner, [selfName]));
    const theirs = full.filter((it) => it && it.name && String(it.owner ?? "").trim() === targetName.trim());
    return { mine, theirs };
  }, [bag, items, selfName, targetName]);

  const giftOptions = useMemo(() => {
    const fromServer = Array.isArray(packet?.giftItems) ? packet.giftItems.filter(Boolean) : [];
    if (Array.isArray(packet?.giftItems)) return fromServer;
    return Array.from(new Set(tradeBags.mine.map((it) => it.name).filter((n) => n && !/^(灵石|银两|铜钱|文钱|货币)$/.test(n))));
  }, [packet?.giftItems, tradeBags.mine]);

  const placeOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of [...places, placeLabel]) {
      const n = String(p || "").trim();
      if (!n || seen.has(n)) continue;
      seen.add(n);
      out.push(n);
    }
    return out;
  }, [places, placeLabel]);

  const submitSpeak = () => {
    if (!onIntent || disabled || !isPresent || !sayText.trim()) return;
    const base = buildSpeechIntent({ actorName: selfName, targetName, text: sayText, tone: sayTone, placeLabel, timeLabel });
    if (!base) return;
    const full = sayPlace
      ? `${base}\n- 地点（玩家选择）：${sayPlace}——正文要把这一幕安排在${sayPlace}（可从当前处前往）。`
      : base;
    onIntent(full);
    setSayText("");
    setSaySent("已送出");
  };

  const tradeIntent = useMemo(() => {
    if (!onIntent) return "";
    const termList = tradeTerms.split(/[；;\n]+/).map((s) => s.trim()).filter(Boolean);
    return buildSocialIntent({
      kind: "trade",
      actorName: selfName,
      targetName,
      text: tradeNote,
      items: give,
      want,
      terms: termList,
      currentPlace: placeLabel || undefined,
      timeLabel: timeLabel || undefined,
    });
  }, [onIntent, selfName, targetName, tradeNote, give, want, tradeTerms, placeLabel, timeLabel]);

  const submitTrade = () => {
    if (!onIntent || disabled || !isPresent || !tradeIntent) return;
    onIntent(tradeIntent);
    setGive([]);
    setWant([]);
    setTradeNote("");
    setTradeTerms("");
    setSubMode("");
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

  const isAttackOpen = openCat === "极端" && !!attackSlot && subMode !== "" ? subMode === "attack" : (openCat === "极端" && !!attackSlot && !picked);

  return (
    <section className="mv-panel mv-inline mvi" aria-label={`与${targetName}互动`}>
      <div className="mvi-top">
        <div className="mvi-who">
          <RoleCardIndex card={roleCard} sagaId={sagaId} fallbackSheet={sheet || null} size={32} showSub={false} />
          {relation && relation !== "未识" && <span className="mvi-rel">{relation}</span>}
        </div>
        {!isPresent && (
          <div className="mvi-away">
            <span>不在身边</span>
            {onOpenRemote && (
              <button type="button" className="mvi-remote-btn" onClick={onOpenRemote}>传音</button>
            )}
          </div>
        )}
      </div>

      {(err || actErr) && <p className="mvi-err" role="alert">{actErr || err}</p>}
      {!packet && !err && <p className="mvi-dim">……</p>}

      {packet?.ok && (
        <>
          {/* 顶层严格保留三枚：交流 / 来往 / 恶意 */}
          <div className="mvi-catbar" role="tablist" aria-label="互动分类">
            {CAT_ORDER.map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={openCat === c}
                aria-expanded={openCat === c}
                className={`mvi-cat${c === "极端" ? " mvi-cat-dread" : ""}${openCat === c ? " is-on" : ""}`}
                onClick={() => {
                  setOpenCat(c);
                  setPicked(null);
                  setActErr("");
                  setSaySent("");
                  setSubMode(c === "极端" && attackSlot ? "attack" : c === "交流" && onIntent ? "talk" : "");
                }}
              >
                {CAT_LABEL[c]}
              </button>
            ))}
          </div>

          <div className="mvi-drawer" role="tabpanel">
            {/* 动作芯片栏 */}
            <div className="mvi-chips">
              {/* 交流页签：新增「交谈」快捷入口 */}
              {openCat === "交流" && onIntent && (
                <button
                  type="button"
                  className={`mvi-chip mvi-chip-key${subMode === "talk" ? " is-picked" : ""}${!isPresent ? " is-grey" : ""}`}
                  disabled={!isPresent || disabled}
                  aria-pressed={subMode === "talk"}
                  onClick={() => toggleSub("talk")}
                >
                  <span>交谈</span>
                </button>
              )}

              {/* 来往页签：突出 交易 / 赠送 / 抚摸 + 其他动词 */}
              {openCat === "行动" && (
                <>
                  <button
                    type="button"
                    data-testid="mvi-btn-trade"
                    className={`mvi-chip mvi-chip-key${subMode === "trade" ? " is-picked" : ""}${!isPresent ? " is-grey" : ""}`}
                    disabled={!isPresent || disabled || !onIntent}
                    aria-pressed={subMode === "trade"}
                    onClick={() => toggleSub("trade")}
                  >
                    <span>交易</span>
                  </button>
                  <button
                    type="button"
                    data-testid="mvi-btn-gift"
                    className={`mvi-chip mvi-chip-key${subMode === "gift" ? " is-picked" : ""}${!isPresent ? " is-grey" : ""}`}
                    disabled={!isPresent || !!busy}
                    aria-pressed={subMode === "gift"}
                    onClick={() => toggleSub("gift")}
                  >
                    <span>赠送</span>
                  </button>
                  {isPresent && !disabled && shadowSlot?.("return")}
                </>
              )}

              {/* 恶意页签：攻击置前 */}
              {openCat === "极端" && attackSlot && (
                <button
                  type="button"
                  data-testid="mvi-btn-attack"
                  className={`mvi-chip mvi-chip-dread mvi-chip-key${isAttackOpen ? " is-picked" : ""}`}
                  aria-pressed={isAttackOpen}
                  onClick={() => toggleSub("attack")}
                >
                  <span>攻击</span>
                </button>
              )}

              {/* 服务端动态动词（观察 / 打听 / 抚摸 / 邀请 / 偷窃 / 威胁 / 羁留 / 侵犯） */}
              {townPeer && openCat === "交流" && (
                <button type="button" className={`mvi-chip mvi-chip-key${subMode==="ask"?" is-picked":""}`}
                  disabled={disabled || !!busy} aria-pressed={subMode==="ask"} onClick={()=>toggleSub("ask")}>打听</button>
              )}
              {activeVerbs.map((v) => {
                if ((townPeer && v.id==="ask") || (shadowSlot && v.id==="steal")) return null;
                const lab = VERB_LABEL[v.id] || v.label;
                const isTouch = v.id === "touch";
                return (
                  <button
                    key={v.id}
                    type="button"
                    data-testid={isTouch ? "mvi-btn-touch" : undefined}
                    className={`mvi-chip${isTouch ? " mvi-chip-key mvi-chip-soft" : ""}${v.id === "crossline" ? " mvi-chip-dread" : ""}${v.enabled ? "" : " is-grey"}${v.fresh ? " is-fresh" : ""}${picked?.id === v.id ? " is-picked" : ""}`}
                    disabled={!v.enabled || !!busy}
                    aria-pressed={picked?.id === v.id}
                    onClick={() => pickVerb(v)}
                  >
                    <span>{v.enabled && busy === v.id ? "……" : lab}</span>
                    {!v.enabled && v.reason && v.reason !== "时机未到" && <small>{v.reason}</small>}
                  </button>
                );
              })}
            </div>

            {openCat==="极端" && shadowSlot && <div className="mvi-subpanel" aria-label="江湖行动">{shadowSlot("act")}</div>}
            {townPeer && openCat === "交流" && subMode === "ask" &&
              <TidingsDesk sessionId={sessionId} mode="room" peer={targetName} onChanged={onChanged}/>}
            {townPeer && openCat === "行动" && subMode === "trade" &&
              <BarterDesk sessionId={sessionId} spot="town" peer={targetName} onChanged={onChanged}/>}
            {/* ── 交流 · 当面交谈 ── */}
            {openCat === "交流" && subMode === "talk" && onIntent && (
              <div className="mvi-subpanel" data-testid="mvi-panel-talk">
                <div className="mvi-subhead">
                  <b>当面交谈</b>
                  <span>{isPresent ? `对${targetName}开口` : "需先见面"}</span>
                </div>
                <textarea
                  className="mvi-input mvi-words"
                  rows={2}
                  maxLength={400}
                  value={sayText}
                  disabled={!isPresent || disabled}
                  onChange={(e) => { setSayText(e.target.value); setSaySent(""); }}
                  placeholder={`想对${targetName}说什么…`}
                  aria-label={`想对${targetName}说的话`}
                />
                <div className="mvi-tones" role="group" aria-label="语气">
                  {TONES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`mvi-tone${sayTone === t ? " is-on" : ""}`}
                      aria-pressed={sayTone === t}
                      disabled={!isPresent || disabled}
                      onClick={() => setSayTone((v) => (v === t ? "" : t))}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <div className="mvi-actions">
                  {placeOptions.length > 0 && (
                    <select
                      className="mvi-input mvi-place-sel"
                      value={sayPlace}
                      disabled={!isPresent || disabled}
                      onChange={(e) => setSayPlace(e.target.value)}
                      aria-label="选择地点"
                    >
                      <option value="">此处</option>
                      {placeOptions.map((p) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    className="mvi-send"
                    disabled={!isPresent || disabled || !sayText.trim()}
                    onClick={submitSpeak}
                  >
                    说出口
                  </button>
                  {saySent && <span className="mvi-sent" role="status">{saySent}</span>}
                </div>
              </div>
            )}

            {/* ── 来往 · 交易（双背包报价板） ── */}
            {!townPeer && openCat === "行动" && subMode === "trade" && onIntent && (
              <div className="mvi-subpanel" data-testid="mvi-panel-trade">
                <TradeBoard
                  actorName={selfName}
                  targetName={targetName}
                  mine={tradeBags.mine}
                  theirs={tradeBags.theirs}
                  give={give}
                  want={want}
                  disabled={!isPresent || disabled}
                  onGiveChange={setGive}
                  onWantChange={setWant}
                />
                <input
                  type="text"
                  className="mvi-input"
                  value={tradeNote}
                  maxLength={240}
                  disabled={!isPresent || disabled}
                  onChange={(e) => setTradeNote(e.target.value)}
                  placeholder="怎么开口报价…"
                  aria-label="交易附言"
                />
                <input
                  type="text"
                  className="mvi-input"
                  value={tradeTerms}
                  maxLength={240}
                  disabled={!isPresent || disabled}
                  onChange={(e) => setTradeTerms(e.target.value)}
                  placeholder="附加条件或承诺（可选）"
                  aria-label="附加条件或承诺"
                />
                <div className="mvi-actions">
                  <button
                    type="button"
                    className="mvi-send"
                    disabled={!isPresent || disabled || !tradeIntent}
                    onClick={submitTrade}
                  >
                    报价
                  </button>
                  <button type="button" className="mvi-cancel" onClick={() => setSubMode("")}>收起</button>
                </div>
              </div>
            )}

            {/* ── 来往 · 赠送（真实服务端结算 + 即时回话） ── */}
            {openCat === "行动" && subMode === "gift" && (
              <div className="mvi-subpanel" data-testid="mvi-panel-gift">
                <div className="mvi-subhead">
                  <b>赠送</b>
                  <span>{wallet ? `随身 ${walletAmount} ${currency}` : "挑选心意"}</span>
                </div>
                {giftOptions.length > 0 ? (
                  <div className="mvi-picks" role="group" aria-label="挑选赠送物品">
                    {giftOptions.map((name) => (
                      <button
                        key={name}
                        type="button"
                        className={`mvi-pick${giftItem === name ? " is-on" : ""}`}
                        aria-pressed={giftItem === name}
                        onClick={() => setGiftItem((cur) => (cur === name ? "" : name))}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="mvi-dim">行囊里暂无可送物件，也可直接添{currency}。</p>
                )}
                <div className="mvi-moneyrow">
                  <span className="mvi-lab">另添</span>
                  <input
                    type="number"
                    min={0}
                    max={walletAmount > 0 ? walletAmount : undefined}
                    className="mvi-input mvi-money"
                    value={giftMoney}
                    onChange={(e) => setGiftMoney(e.target.value)}
                    placeholder="0"
                    aria-label={`赠送${currency}数目`}
                  />
                  <span className="mvi-coin">{currency}</span>
                </div>
                <input
                  type="text"
                  className="mvi-input"
                  value={giftWords}
                  maxLength={200}
                  onChange={(e) => setGiftWords(e.target.value)}
                  placeholder="附一句想说的话（可选）"
                  aria-label="赠送附言"
                />
                <div className="mvi-actions">
                  <button
                    type="button"
                    className="mvi-send"
                    disabled={!isPresent || !!busy || (!giftItem && Number(giftMoney || 0) <= 0)}
                    onClick={() => void submitGift()}
                  >
                    {busy === "gift" ? "……" : "递过去"}
                  </button>
                  <button type="button" className="mvi-cancel" onClick={() => setSubMode("")}>收起</button>
                </div>
              </div>
            )}

            {/* ── 恶意 · 部位攻击（与人偶联动） ── */}
            {openCat === "极端" && isAttackOpen && attackSlot}

            {/* ── 选中的即时动词（观察外：打听 / 抚摸 / 邀请 / 偷窃 / 威胁 / 羁留 / 侵犯） ── */}
            {picked && (
              <div className="mvi-act" aria-label={`${VERB_LABEL[picked.id] || picked.label}${targetName}`}>
                {picked.id === "touch" && selectedZoneLabel && (
                  <div className="mvi-zone-pill">联动部位：{selectedZoneLabel}</div>
                )}
                <textarea
                  className="mvi-input mvi-words"
                  aria-label={`对${targetName}说什么`}
                  placeholder={
                    picked.id === "ask"
                      ? "想打听什么（可留空）"
                      : picked.id === "touch"
                        ? (selectedZoneLabel ? `轻抚${targetName}的${selectedZoneLabel}…` : "怎么抚摸（可留空）")
                        : "附一句或细节（可留空）"
                  }
                  value={words}
                  maxLength={200}
                  onChange={(e) => setWords(e.target.value)}
                />
                <div className="mvi-actions">
                  <button
                    type="button"
                    className="mvi-send"
                    disabled={!!busy}
                    onClick={() => {
                      const extra = picked.id === "touch" && selectedZoneLabel && !words.trim()
                        ? `伸手轻抚${targetName}的${selectedZoneLabel}`
                        : picked.id === "touch" && selectedZoneLabel
                          ? `（${selectedZoneLabel}）${words.trim()}`
                          : undefined;
                      void submitVerb(picked, true, extra);
                    }}
                  >
                    {busy === picked.id ? "……" : (SUBMIT_LABEL[picked.id] || "动手")}
                  </button>
                  <button type="button" className="mvi-cancel" disabled={!!busy} onClick={() => { setPicked(null); setActErr(""); }}>收起</button>
                </div>
              </div>
            )}

            {/* ── 底部统一自由推演栏 ── */}
            {onIntent && (
              <div className="mvi-free">
                <input
                  type="text"
                  className="mvi-input mvi-free-input"
                  aria-label={`自由${CAT_LABEL[openCat] || "互动"}输入`}
                  placeholder={`自由${CAT_LABEL[openCat] || "互动"}：写一句想对${targetName}做的事`}
                  value={freeText}
                  disabled={disabled}
                  onChange={(e) => setFreeText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const txt = freeText.trim();
                      if (!txt || disabled) return;
                      onIntent(`我对${targetName}：${txt}`);
                      setFreeText("");
                    }
                  }}
                />
                <button
                  type="button"
                  className="mvi-send mvi-free-btn"
                  disabled={!freeText.trim() || disabled}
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
          </div>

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
                <p className="mvi-note">{rx?.accepted === false || outcome.status === "refused" ? "对方没有收下。" : "已收下。"}</p>
              )}
              {packet.relation?.note && relationWords(packet.relation.changed) && (
                <p className="mvi-note mvi-rel-echo">{relationWords(packet.relation.changed)} · {packet.relation.note}</p>
              )}
              {outcome.intent && onIntent && (
                <button type="button" className="mvi-go" onClick={() => { onIntent(outcome.intent as string); }}>顺势往下</button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
