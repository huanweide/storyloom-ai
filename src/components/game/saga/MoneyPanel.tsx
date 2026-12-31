"use client";

/**
 * MoneyPanel —— 「钱囊 · 行商」浮层（v3.49.0 P5+P6）
 *  - 钱囊（v3.67.0）：只留余额与行商街入口；物价系数与锚价表收回幕后，玩家不碰。
 *    赠银已并入角色卡里的通用「赠送」动词（可送礼、垫灵石、附言，收下才扣），这里不再单独摆一套。
 *  - 行商店铺：开店、本期 10 件想进货→买进库、上架/下架/退掉（回收三成）、每轮到店 5 件、
 *    店长特惠气运（全店八折 / 一折，12 章）—— 店长情愿给你的，才是这价。
 * 纯展示 + 调接口；账本在 extensions.economy，走 /api/game/world/economy 与 /api/game/world/shop。
 */
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MerchantPanel } from "./MerchantPanel";
import { DungeonPanel } from "./DungeonPanel";

interface Wallet { currency: string; amount: number }
interface Incoming { name: string; kind: string; cost: number }
interface Goods { name: string; kind: string; cost?: number; price: number; stock: number }
interface Shop {
  id: string; name: string; owner: string; share?: number; chapterOpened: number;
  shelf: Goods[]; warehouse: Array<{ name: string; kind: string; cost: number; stock: number }>;
  discount?: { factor: number; untilChapter: number } | null;
  incoming?: Incoming[];
}
export function MoneyPanel({ sessionId, meName, onClose }: { sessionId: string; meName?: string; onClose: () => void }) {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [shops, setShops] = useState<Shop[]>([]);
  const [chapter, setChapter] = useState(1);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [newName, setNewName] = useState("");
  const [selShop, setSelShop] = useState<string>("");
  const [priceDraft, setPriceDraft] = useState<Record<string, string>>({});
  // v3.61.0：行商街——推门进街，逛每位 NPC 掌柜自己的铺子
  const [merchantOpen, setMerchantOpen] = useState(false);
  // v3.82.0：行商街巷尾的暗门 → 暗牢（单个建筑，不另开世界地图）
  const [dungeonOpen, setDungeonOpen] = useState(false);

  // v3.57.0：面板打开时收起全站挂载的音乐圆钮（.nv-gbar-dock），免得它压在面板里的店铺标题上
  useEffect(() => {
    document.body.classList.add("ec-panel-open");
    return () => { document.body.classList.remove("ec-panel-open"); };
  }, []);

  const load = useCallback(async () => {
    try {
      const [e, s] = await Promise.all([
        fetch(`/api/game/world/economy?sessionId=${encodeURIComponent(sessionId)}`).then((r) => r.json()),
        fetch(`/api/game/world/shop?sessionId=${encodeURIComponent(sessionId)}`).then((r) => r.json()),
      ]);
      if (e?.ok) {
        setWallet(e.wallet);
      }
      if (s?.ok) {
        setShops(s.shops || []);
        setChapter(s.chapter || 1);
        setSelShop((prev) => prev || s.shops?.[0]?.id || "");
      }
    } catch { setErr("读不到账本。"); }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);

  async function postShop(body: Record<string, unknown>, label: string) {
    setBusy(label); setErr(""); setMsg("");
    try {
      const r = await fetch("/api/game/world/shop", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, ...body, requestId: crypto.randomUUID() }) }).then((x) => x.json());
      if (!r?.ok) { setErr(r?.error || "没成功"); return; }
      setMsg(r.msg || "办好了");
      if (r.wallet) setWallet(r.wallet);
      await load();
    } catch { setErr("网络不稳。"); } finally { setBusy(""); }
  }

  const shop = shops.find((s) => s.id === selShop) || null;
  const cur = wallet?.currency || "灵石";

  return (
    <div className="di-panel at-panel ec-panel" data-target={meName || ""} role="dialog" aria-label="钱囊与行商店铺">
      <div className="di-top">
        <button type="button" className="ec-back" onClick={onClose}>‹ 返回</button>
        <span className="di-title">💰 钱囊 · 行商店铺</span>
        <button type="button" className="di-close" onClick={onClose} aria-label="关闭">✕</button>
      </div>
      <div className="di-scroll custom-scrollbar ec-scroll">
        {err && <p className="di-err ec-err" role="alert">{err}</p>}

        <section className="ec-sec ec-merchant-entry" aria-label="行商街">
          <p className="ft-sec-h">行商街 · 掌柜们的铺子</p>
          <button type="button" className="ec-merchant-go" onClick={() => setMerchantOpen(true)}>
            <span className="ec-merchant-go-icon" aria-hidden="true">🏮</span>
            <span className="ec-merchant-go-text">
              <b>逛行商街</b>
              <small>推门进掌柜的铺子：看货、讲价、搭句话——聊过买过，下回待遇就不一样。</small>
            </span>
            <span className="ec-merchant-go-arrow" aria-hidden="true">›</span>
          </button>
        </section>

        <section className="ec-sec" aria-label="钱囊">
          <p className="ft-sec-h">钱囊</p>
          <p className="ec-wallet" data-wallet><b>{wallet ? `${wallet.amount} ${cur}` : "…"}</b><span className="ec-wallet-sub">主币：{cur}（按世界设定认）</span></p>
        </section>

        <section className="ec-sec" aria-label="行商店铺">
          <p className="ft-sec-h">行商店铺（第 {chapter} 章）</p>
          <div className="ec-open">
            <input className="ft-input ec-open-input" aria-label="新店名" placeholder="给新行商店铺起个名（如：霓裳衣阁）" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={30} />
            <button type="button" className="ec-btn ec-primary" disabled={!!busy} onClick={() => { void postShop({ action: "openShop", name: newName.trim() || "无名行商小店", owner: meName || "主角" }, "开"); setNewName(""); }}>开一家行商店</button>
          </div>
          {!shops.length && <p className="at-note">还没有店铺。开一家：店长可以是{meName || "你"}自己，也可以是相识的人；开张后每章有 10 件想进货的货，每轮到店 5 件，货架最多 15 个货位、库房最多 120 件。</p>}
          {shops.length > 0 && (
            <>
              <div className="ec-shop-tabs" role="tablist">
                {shops.map((s) => (
                  <button key={s.id} type="button" role="tab" aria-selected={selShop === s.id} className={`ec-shop-tab${selShop === s.id ? " is-on" : ""}`} onClick={() => setSelShop(s.id)}>
                    {s.name}<span className="ec-shop-own">{s.owner === (meName || "主角") ? "自营" : `店长 ${s.owner}`}</span>
                  </button>
                ))}
              </div>
              {shop && (
                <>
                  <div className="ec-shop-head">
                    <b>{shop.name}</b>
                    <span>{shop.discount ? `特惠 ${shop.discount.factor === 0.1 ? "一折" : "八折"} 至第 ${shop.discount.untilChapter} 章` : "原价"}</span>
                    <button type="button" className="ec-btn" disabled={!!busy} onClick={() => void postShop({ action: "arrivals", shopId: shop.id }, "到店")}>本轮到店 5 件</button>
                  </div>
                  <div className="ec-discounts" role="group" aria-label="店长特惠气运">
                    <span className="ec-discounts-k">特惠气运（12 章）：</span>
                    <button type="button" className="ec-btn ec-hot" disabled={!!busy} onClick={() => void postShop({ action: "discount", shopId: shop.id, factor: 0.8 }, "特惠")} title="店长情愿给你让利：全店八折，持续 12 章">八折 · 店长卖了人情</button>
                    <button type="button" className="ec-btn ec-hot" disabled={!!busy} onClick={() => void postShop({ action: "discount", shopId: shop.id, factor: 0.1 }, "特惠")} title="全店一折，持续 12 章——店长这一阵进不起货了">一折 · 全店大放血</button>
                  </div>

                  <h4 className="ec-h">本期想进的货（{shop.incoming?.length || 0} 件）</h4>
                  <ul className="ec-list">
                    {(shop.incoming || []).map((g) => (
                      <li key={g.name} className="ec-row">
                        <span className="ec-g-name">{g.name}<em>{g.kind}</em></span>
                        <span className="ec-g-cost">进价 {g.cost}</span>
                        <button type="button" className="ec-btn" disabled={!!busy} onClick={() => void postShop({ action: "buyIncoming", shopId: shop.id, incoming: g, qty: 1 }, "进")}>买 1 件</button>
                      </li>
                    ))}
                  </ul>

                  <h4 className="ec-h">货架（{shop.shelf.length} / 15 个货位）</h4>
                  {!shop.shelf.length && <p className="at-note">货架还空着——从下面「库房」把货上架，顾客才会看见。</p>}
                  <ul className="ec-list">
                    {shop.shelf.map((g) => (
                      <li key={g.name} className="ec-row">
                        <span className="ec-g-name">{g.name}<em>库存 {g.stock}</em></span>
                      <span className="ec-g-price">{g.price} {cur}</span>
                      <button type="button" className="ec-btn ec-primary ec-sell-btn" disabled={!!busy} onClick={() => void postShop({ action: "sell", shopId: shop.id, name: g.name, qty: 1 }, "卖")} title="卖出一件：按定价与当下有效的店长特惠结算，主角入账自己的分成">卖 1 件</button>
                      <button type="button" className="ec-btn" disabled={!!busy} onClick={() => void postShop({ action: "takeOffShelf", shopId: shop.id, name: g.name, qty: 1 }, "下")}>下架</button>
                      </li>
                    ))}
                  </ul>

                  <h4 className="ec-h">库房（{[...shop.warehouse].reduce((n, g) => n + g.stock, 0)} / 120 件）</h4>
                  {!shop.warehouse.length && <p className="at-note">库房还空着。先在「本期想进的货」里买进一批。</p>}
                  <ul className="ec-list">
                    {shop.warehouse.map((g) => (
                      <li key={g.name} className="ec-row">
                        <span className="ec-g-name">{g.name}<em>{g.kind} · 进价 {g.cost} · 存 {g.stock}</em></span>
                        <input className="ft-input ec-price-in" aria-label={`给 ${g.name} 定价`} placeholder="卖价" inputMode="numeric" value={priceDraft[`${shop.id}:${g.name}`] ?? ""} onChange={(e) => setPriceDraft((p) => ({ ...p, [`${shop.id}:${g.name}`]: e.target.value.replace(/[^\d]/g, "") }))} />
                        <button type="button" className="ec-btn" disabled={!!busy || !priceDraft[`${shop.id}:${g.name}`]} onClick={() => void postShop({ action: "setPrice", shopId: shop.id, name: g.name, price: Number(priceDraft[`${shop.id}:${g.name}`]) }, "价")}>定价</button>
                        <button type="button" className="ec-btn" disabled={!!busy} onClick={() => void postShop({ action: "putOnShelf", shopId: shop.id, name: g.name, qty: 1 }, "上")}>上架</button>
                        <button type="button" className="ec-btn ec-ghost" disabled={!!busy} onClick={() => void postShop({ action: "refund", shopId: shop.id, name: g.name }, "退")} title="退掉：只回收三成进价">退掉</button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </section>
        {msg && <p className="ec-msg" role="status">{msg}</p>}
        {busy && <p className="at-note">{busy}…</p>}
      </div>
      {merchantOpen && typeof document !== "undefined" && createPortal(
        <MerchantPanel
          sessionId={sessionId}
          meName={meName}
          onClose={() => setMerchantOpen(false)}
          onWallet={(w) => { setWallet(w); }}
          onOpenDungeon={() => { setMerchantOpen(false); setDungeonOpen(true); }}
        />,
        document.body,
      )}
      {dungeonOpen && typeof document !== "undefined" && createPortal(
        <DungeonPanel
          sessionId={sessionId}
          meName={meName}
          onClose={() => { setDungeonOpen(false); setMerchantOpen(true); }}
        />,
        document.body,
      )}
    </div>
  );
}
