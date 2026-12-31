"use client";

/**
 * MerchantPanel —— 行商街（v3.61.0）
 *
 * 从「钱囊 · 行商」推门进街：
 *   · 街上摆着几位 NPC 掌柜各自的铺子（药铺、食肆、布庄、兵刃、首饰、茶寮、杂货、书肆），
 *     每间铺子有招牌、掌柜、货架与今日余货——不是一张列表，是一条可以逛的街。
 *   · 推门进店：左边是掌柜本人（关系、熟客账、对话气泡），右边是今日货架（实价、原价、余货、买一件）。
 *   · 搭句话 / 讲讲价 / 买一件都会落进这位掌柜的小账本：聊过、买过、让过价，下回再来待遇不同。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { merchantDiscountWord } from "@/core/game/merchant";
import type { MerchantReaction, MerchantShopView } from "@/core/game/merchant";

interface Wallet {
  currency: string;
  amount: number;
}

interface Receipt {
  name: string;
  qty: number;
  unit: string;
  total: number;
  currency: string;
}

interface MerchantResp {
  ok: boolean;
  error?: string;
  msg?: string;
  me?: string;
  round?: number;
  wallet?: Wallet;
  currency?: string;
  shops?: MerchantShopView[];
  shop?: MerchantShopView;
  reaction?: MerchantReaction;
  outcome?: string;
  receipt?: Receipt;
}

interface StreetData {
  me: string;
  round: number;
  wallet: Wallet;
  currency: string;
  shops: MerchantShopView[];
}

interface LiveLine {
  shopId: string;
  reaction: MerchantReaction;
  receipt?: Receipt;
}

const THEME_ORDER: Array<{ key: string; label: string }> = [
  { key: "all", label: "整条街" },
  { key: "herb", label: "药铺" },
  { key: "food", label: "食肆" },
  { key: "tea", label: "茶寮" },
  { key: "cloth", label: "布庄" },
  { key: "arms", label: "兵刃" },
  { key: "adorn", label: "首饰" },
  { key: "curio", label: "杂货" },
  { key: "books", label: "书肆" },
];

function money(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString("zh-CN");
}

export function MerchantPanel({
  sessionId,
  meName,
  onClose,
  onWallet,
  onOpenDungeon,
}: {
  sessionId: string;
  meName?: string;
  onClose: () => void;
  onWallet?: (w: Wallet) => void;
  /** v3.82.0：巷尾暗门——通往地牢（只做单个建筑，从行商街进入） */
  onOpenDungeon?: () => void;
}) {
  const [data, setData] = useState<StreetData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState("");
  const [keeperId, setKeeperId] = useState<string | null>(null);
  const [themeFilter, setThemeFilter] = useState("all");
  const [busy, setBusy] = useState<"" | "talk" | "haggle" | "buy">("");
  const [flash, setFlash] = useState<{ tone: "ok" | "info" | "err"; text: string } | null>(null);
  const [live, setLive] = useState<LiveLine | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const backRef = useRef<HTMLButtonElement | null>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    document.body.classList.add("mn-panel-open");
    return () => {
      aliveRef.current = false;
      document.body.classList.remove("mn-panel-open");
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadErr("");
    try {
      const r = await fetch(`/api/game/world/merchant?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const j = (await r.json()) as MerchantResp;
      if (!aliveRef.current) return;
      if (!r.ok || !j.ok || !Array.isArray(j.shops) || !j.wallet) {
        setLoadErr(j.error || "行商街没能开张——稍后再来看看。");
        return;
      }
      setData({
        me: String(j.me || meName || "主角"),
        round: Number(j.round) || 1,
        wallet: j.wallet,
        currency: String(j.currency || j.wallet.currency || "灵石"),
        shops: j.shops,
      });
    } catch {
      if (aliveRef.current) setLoadErr("连不上行商街——看看网络，或是稍后再来。");
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, [sessionId, meName]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (busy) return;
      if (keeperId) setKeeperId(null);
      else onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keeperId, busy, onClose]);

  useEffect(() => {
    if (keeperId && scrollRef.current) scrollRef.current.scrollTop = 0;
    if (keeperId) backRef.current?.focus({ preventScroll: true });
  }, [keeperId]);

  const shop = data && keeperId ? data.shops.find((s) => s.id === keeperId) || null : null;
  const currency = data?.currency || "灵石";

  const mergeShop = useCallback((j: MerchantResp) => {
    if (j.wallet) onWallet?.(j.wallet);
    setData((prev) => {
      if (!prev) return prev;
      const nextWallet = j.wallet || prev.wallet;
      if (!j.shop) return { ...prev, wallet: nextWallet };
      return {
        ...prev,
        wallet: nextWallet,
        shops: prev.shops.map((s) => (s.id === j.shop?.id ? (j.shop as MerchantShopView) : s)),
      };
    });
  }, [onWallet]);

  const enter = useCallback((id: string) => {
    if (busy) return;
    setKeeperId(id);
    setFlash(null);
  }, [busy]);

  const back = useCallback(() => {
    if (busy) return;
    setKeeperId(null);
    setFlash(null);
  }, [busy]);

  const act = useCallback(async (action: "talk" | "haggle") => {
    if (!keeperId || busy) return;
    const sid = keeperId;
    setBusy(action);
    setFlash(null);
    try {
      const r = await fetch("/api/game/world/merchant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, action, shopId: sid, requestId: crypto.randomUUID() }),
      });
      const j = (await r.json().catch(() => ({ ok: false, error: "掌柜没应声（返回格式不对）。" }))) as MerchantResp;
      if (!aliveRef.current) return;
      if (!r.ok || !j.ok) {
        setFlash({ tone: "err", text: j.error || "这一下没成，再试一回。" });
        return;
      }
      mergeShop(j);
      if (j.reaction) setLive({ shopId: sid, reaction: j.reaction });
      setFlash({ tone: j.outcome === "no" || j.outcome === "already" ? "info" : "ok", text: j.msg || "" });
    } catch {
      if (aliveRef.current) setFlash({ tone: "err", text: "连不上行商街——这一句没递到掌柜耳朵里。" });
    } finally {
      if (aliveRef.current) setBusy("");
    }
  }, [keeperId, busy, sessionId, mergeShop]);

  const buy = useCallback(async (goodName: string) => {
    if (!keeperId || busy) return;
    const sid = keeperId;
    setBusy("buy");
    setFlash(null);
    try {
      const r = await fetch("/api/game/world/merchant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, requestId: crypto.randomUUID(), action: "buy", shopId: sid, name: goodName, qty: 1 }),
      });
      const j = (await r.json().catch(() => ({ ok: false, error: "掌柜没应声（返回格式不对）。" }))) as MerchantResp;
      if (!aliveRef.current) return;
      if (!r.ok || !j.ok) {
        if (j.wallet) mergeShop({ ok: false, wallet: j.wallet });
        setFlash({ tone: "err", text: j.error || "这桩买卖没成。" });
        return;
      }
      mergeShop(j);
      if (j.reaction) setLive({ shopId: sid, reaction: j.reaction, receipt: j.receipt });
      setFlash({ tone: "ok", text: j.msg || "" });
    } catch {
      if (aliveRef.current) setFlash({ tone: "err", text: "连不上行商街——钱没动，货也没动，稍后再试。" });
    } finally {
      if (aliveRef.current) setBusy("");
    }
  }, [keeperId, busy, sessionId, mergeShop]);

  const cur = data?.currency || "灵石";
  const wall = data?.wallet.amount ?? 0;
  const filteredShops = data ? (themeFilter === "all" ? data.shops : data.shops.filter((s) => s.theme === themeFilter)) : [];
  const liveHere = live && shop && live.shopId === shop.id ? live : null;
  const bubbleSay = shop ? (liveHere ? liveHere.reaction.npcSay : shop.lastLine || shop.greeting) : "";
  const bubbleBody = liveHere?.reaction.npcBody || "";
  const bubbleMood = liveHere?.reaction.mood || "";
  const thinkLabel = busy === "talk" ? "掌柜正听着，斟酌着怎么回你…" : busy === "haggle" ? "掌柜眯起眼，拨了拨算盘…" : busy === "buy" ? "掌柜正把货给你包起来…" : "";

  return (
    <div className="mn-panel" role="dialog" aria-label="行商街" data-busy={busy ? "1" : "0"}>
      <div className="mn-top">
        <div className="mn-top-left">
          {shop ? (
            <button ref={backRef} type="button" className="mn-back" onClick={back} disabled={!!busy}>‹ 回行商街</button>
          ) : (
            <span className="mn-brand"><i aria-hidden="true">🏮</i>行商街</span>
          )}
          <span className="mn-top-sub">{shop ? `${shop.themeLabel} · ${shop.keeperTitle}` : data ? `今夜亮着 ${data.shops.length} 盏灯 · 第 ${data.round} 轮` : "掌灯中"}</span>
        </div>
        <div className="mn-top-right">
          <span className="mn-purse" title="你的钱囊"><span>钱囊</span><b data-wallet>{money(wall)}</b><i>{cur}</i></span>
          <button type="button" className="mn-close" onClick={onClose} disabled={!!busy} aria-label="关闭行商街">✕</button>
        </div>
      </div>

      <div className="mn-scroll custom-scrollbar" ref={scrollRef}>
        {loading && !data && (
          <div className="mn-loading" role="status">
            <span className="mn-lantern" aria-hidden="true" />
            <p>行商街正在掌灯…</p>
          </div>
        )}

        {!loading && loadErr && !data && (
          <div className="mn-error" role="alert">
            <span className="mn-error-mark" aria-hidden="true">灯</span>
            <p>{loadErr}</p>
            <button type="button" className="mn-retry" onClick={() => void load()}>再掌一回灯</button>
          </div>
        )}

        {data && !shop && (
          <div className="mn-street">
            <section className="mn-lane" aria-label="行商街招牌">
              <div className="mn-lights" aria-hidden="true"><i /><i /><i /><i /><i /></div>
              <div className="mn-lane-text">
                <h2>暮色一合，长街的灯就亮了</h2>
                <p>几位掌柜各守一间铺子——先认人，再谈价。聊过、买过，下回推门就是另一番光景。</p>
              </div>
              <div className="mn-lane-seal" aria-hidden="true"><span>行</span><span>商</span></div>
            </section>

            <div className="mn-street-bar">
              <span className="mn-street-title"><b>今夜开张</b><i>{data.shops.length} 间</i></span>
              <div className="mn-filters" role="group" aria-label="按营生看铺子">
                {THEME_ORDER.filter((t) => t.key === "all" || data.shops.some((s) => s.theme === t.key)).map((t) => {
                  const n = t.key === "all" ? data.shops.length : data.shops.filter((s) => s.theme === t.key).length;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      className={`mn-filter${themeFilter === t.key ? " is-on" : ""}`}
                      aria-pressed={themeFilter === t.key}
                      data-filter={t.key}
                      onClick={() => setThemeFilter(t.key)}
                    >
                      {t.label}<small>{n}</small>
                    </button>
                  );
                })}
              </div>
            </div>

            {data.shops.length === 0 ? (
              <div className="mn-empty">
                <span aria-hidden="true">🏮</span>
                <p>这条街上还没有掌柜落脚。</p>
                <small>先同身边的人结识、来往，等缘分够了，自会有人支起摊子。</small>
              </div>
            ) : filteredShops.length === 0 ? (
              <div className="mn-empty mn-empty-small">
                <p>这一门营生今夜没有开张的铺子。</p>
                <button type="button" className="mn-filter mn-filter-reset" onClick={() => setThemeFilter("all")}>看看整条街</button>
              </div>
            ) : (
              <div className="mn-stalls">
                {filteredShops.map((s) => {
                  const g = s.deal ? merchantDiscountWord(s.deal.factor) : "";
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className="mn-stall"
                      data-theme={s.theme}
                      data-keeper={s.keeper}
                      onClick={() => enter(s.id)}
                      aria-label={`推门进${s.shopName}，掌柜${s.keeper}`}
                    >
                      <span className="mn-awning" aria-hidden="true" />
                      <span className="mn-stall-body">
                        <span className="mn-seal" aria-hidden="true">{s.glyph}</span>
                        <span className="mn-stall-main">
                          <span className="mn-stall-head">
                            <b className="mn-shopname">{s.shopName}</b>
                            <span className="mn-keeper">{s.keeper}<i>{s.keeperTitle}</i></span>
                          </span>
                          <span className="mn-tagline">{s.tagline}</span>
                          <span className="mn-peek">
                            {s.goods.slice(0, 3).map((x) => x.name).join(" · ")}
                            {s.goods.length > 3 ? ` · 另 ${s.goods.length - 3} 样` : ""}
                          </span>
                          <span className="mn-stall-foot">
                            <span className="mn-bond">结缘 · <b>{s.bondLabel}</b></span>
                            <span className="mn-stall-badges">
                              {s.regular && <em className="mn-badge mn-badge-regular">熟客</em>}
                              {s.deal ? <em className="mn-badge mn-badge-deal">已应{g}</em> : s.stranger ? <em className="mn-badge mn-badge-new">生面孔</em> : null}
                            </span>
                            <span className="mn-enter">推门进店<span aria-hidden="true">›</span></span>
                          </span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <p className="mn-street-note">今日余货各有定数，卖完这一轮，下一轮掌柜自会补上。物价随这一界的贵贱浮动。</p>
            {onOpenDungeon && (
              <div className="mn-dark-door-wrap">
                <button type="button" className="mn-dark-door" onClick={onOpenDungeon} aria-label="巷尾暗门：通往暗牢">
                  <span className="mn-dark-door-lamp" aria-hidden="true" />
                  <span className="mn-dark-door-text"><b>巷尾 · 一扇不挂牌的窄门</b><small>灯照不到的地方，门缝里透出一点潮冷的铁气。</small></span>
                  <span className="mn-dark-door-arrow" aria-hidden="true">›</span>
                </button>
              </div>
            )}
          </div>
        )}

        {data && shop && (
          <div className="mn-shop" key={shop.id} data-theme={shop.theme}>
            <section className="mn-hero" aria-label={`${shop.shopName}招牌`}>
              <div className="mn-hero-wash" aria-hidden="true" />
              <div className="mn-hero-seal" aria-hidden="true">{shop.glyph}</div>
              <div className="mn-hero-main">
                <div className="mn-hero-sign">
                  <span className="mn-theme-pill">{shop.themeLabel}</span>
                  <h2>{shop.shopName}</h2>
                  <span className="mn-hero-keeper">{shop.keeper}<i>{shop.keeperTitle}</i></span>
                </div>
                <p className="mn-hero-tag">{shop.tagline}</p>
              </div>
              <div className="mn-hero-pills">
                <span className="mn-pill mn-pill-bond">你与掌柜 · <b>{shop.bondLabel}</b></span>
                {shop.regular && <span className="mn-pill mn-pill-regular">熟客</span>}
                {shop.deal && <span className="mn-pill mn-pill-deal">掌柜已应下 {merchantDiscountWord(shop.deal.factor)}</span>}
                {shop.stranger && <span className="mn-pill mn-pill-new">初次照面</span>}
              </div>
            </section>

            <div className="mn-shop-cols">
              <aside className="mn-keeper-col" aria-label="掌柜">
                <div className="mn-keeper-card">
                  <div className="mn-keeper-id">
                    <span className="mn-avatar" aria-hidden="true">{shop.glyph}</span>
                    <span className="mn-keeper-idtext">
                      <b>{shop.keeper}</b>
                      <small>{shop.keeperTitle}</small>
                    </span>
                    {shop.regular && <span className="mn-stamp" aria-hidden="true">熟客</span>}
                  </div>
                  <div className="mn-bubble-wrap">
                    <p className="mn-bubble-label">{shop.keeper}说</p>
                    <div className={`mn-bubble${busy ? " is-thinking" : ""}`} role="status" aria-live="polite" data-bubble>
                      <p className="mn-say">{bubbleSay}</p>
                      {bubbleBody && <p className="mn-body">{bubbleBody}</p>}
                      {bubbleMood && <span className="mn-mood">{bubbleMood}</span>}
                      {busy && <span className="mn-typing" aria-hidden="true"><i /><i /><i /></span>}
                    </div>
                    {busy && <p className="mn-thinking-note">{thinkLabel}</p>}
                  </div>
                  <div className="mn-acts" role="group" aria-label="同掌柜打交道">
                    <button type="button" className="mn-act mn-act-talk" data-act="talk" onClick={() => void act("talk")} disabled={!!busy}>
                      <span aria-hidden="true">🍵</span>{busy === "talk" ? "正说着…" : "搭句话"}
                    </button>
                    <button type="button" className="mn-act mn-act-haggle" data-act="haggle" onClick={() => void act("haggle")} disabled={!!busy || shop.haggled}>
                      <span aria-hidden="true">✍</span>{shop.haggled ? "已讲过价" : busy === "haggle" ? "正讲着…" : "讲讲价"}
                    </button>
                  </div>
                  <p className="mn-hint">
                    {shop.deal
                      ? `掌柜应下的${merchantDiscountWord(shop.deal.factor)}还在——这间铺子的货，到下一轮结束前都按折后价算。`
                      : shop.haggled
                        ? "这一轮已经同掌柜讲过价了。下回再来，或是先混个脸熟。"
                        : shop.regular
                          ? "熟客开口，掌柜多半愿意让到八折。"
                          : "讲价看交情与眼缘：成了整间让价到下一轮，没成也不伤和气。"}
                  </p>
                  <div className="mn-ledger" aria-label="掌柜的熟客账">
                    <span><small>今日已买</small><b>{shop.boughtToday}</b><i>件</i></span>
                    <span><small>聊过</small><b>{shop.talks}</b><i>回</i></span>
                    <span><small>共照顾</small><b>{shop.boughtTotal}</b><i>件</i></span>
                  </div>
                </div>
              </aside>

              <section className="mn-shelf" aria-label="今日货架">
                <div className="mn-shelf-head">
                  <h3>今日货架</h3>
                  <span>{shop.goods.length} 样 · 余货按轮补</span>
                </div>
                <div className="mn-goods">
                  {shop.goods.map((g) => {
                    const soldout = g.stock <= 0;
                    const short = !soldout && wall < g.price;
                    return (
                      <article key={g.name} className={`mn-good${soldout ? " is-soldout" : ""}`} data-good={g.name}>
                        <div className="mn-good-top">
                          <span className="mn-kind">{g.kind}</span>
                          <span className="mn-stock">{soldout ? "今日售罄" : `余 ${g.stock}${g.unit}`}</span>
                        </div>
                        <h4>{g.name}</h4>
                        <p className="mn-good-note">{g.note}</p>
                        <div className="mn-good-foot">
                          <span className="mn-price">
                            {g.listPrice && <s className="mn-old">{money(g.listPrice)}</s>}
                            <b>{money(g.price)}</b><i>{cur}</i>
                          </span>
                          <button
                            type="button"
                            className="mn-buy"
                            data-buy={g.name}
                            disabled={!!busy || soldout || short}
                            onClick={() => void buy(g.name)}
                          >
                            {soldout ? "卖完了" : busy === "buy" ? "包货中…" : "买一件"}
                          </button>
                        </div>
                        {short && <p className="mn-short">还差 {money(g.price - wall)} {cur}</p>}
                        {soldout && <p className="mn-soldout-note">这一轮卖完了，下一轮补货。</p>}
                      </article>
                    );
                  })}
                </div>

                {liveHere?.receipt && (
                  <div className="mn-receipt" role="status">
                    <span className="mn-receipt-stamp" aria-hidden="true">购</span>
                    <span><b>{liveHere.receipt.name}</b> × {liveHere.receipt.qty}{liveHere.receipt.unit}</span>
                    <i>−{money(liveHere.receipt.total)} {liveHere.receipt.currency}</i>
                  </div>
                )}

                {flash && (
                  <p className={`mn-flash mn-flash-${flash.tone}`} role={flash.tone === "err" ? "alert" : "status"}>{flash.text}</p>
                )}
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
