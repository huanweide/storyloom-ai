"use client";

/**
 * BlackMarketStoreView —— 黑市开店经营（进货/货架/账本/兜售）+ 霓裳阁全品类衣铺
 * 嵌入 TownMarketDrawer，沿用纸本暗木黑市风与统一物品卡片格。
 */

import { useCallback, useEffect, useState } from "react";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import { ImageLightbox, type LightboxPayload } from "./ImageLightbox";

interface ImportItem {
  id: string;
  name: string;
  category: string;
  rarity: string;
  quotedCost: number;
  marketValue: number;
  qty: number;
  delayRounds: number;
  backstory: string;
  sellingPoint: string;
  tags: string[];
}
interface InTransit {
  orderId: string;
  item: ImportItem;
  arriveRound: number;
  paidAmount: number;
}
interface ShelfItem {
  id: string;
  name: string;
  askPrice: number;
  marketValue: number;
  qty: number;
  appeal: number;
}
interface Receipt {
  id: string;
  round: number;
  itemName: string;
  soldPrice: number;
  buyerType: string;
  note: string;
  hook?: string;
}
interface ClothGood {
  id: string;
  name: string;
  subCategory: string;
  slot: string;
  price: number;
  rarity: string;
  note: string;
}

const RARITY_COLOR: Record<string, string> = {
  common: "#8a7660",
  fine: "#4f7a5b",
  rare: "#4b6a9a",
  legend: "#a5382a",
};
const RARITY_ZH: Record<string, string> = { common: "凡", fine: "良", rare: "珍", legend: "绝" };

export function BlackMarketStoreView({
  sessionId,
  sagaId,
  mode,
  onBalanceChange,
}: {
  sessionId: string;
  sagaId?: string;
  mode: "black-store" | "cloth-shop";
  onBalanceChange?: () => void;
}) {
  const [subTab, setSubTab] = useState<"import" | "shelf" | "ledger" | "pitch">("import");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [currency, setCurrency] = useState("灵石");
  const [balance, setBalance] = useState(0);
  const [round, setRound] = useState(1);
  const [formula, setFormula] = useState<"conservative" | "balanced">("balanced");
  const [intent, setIntent] = useState("");
  const [clothPref, setClothPref] = useState("");
  const [clothCat, setClothCat] = useState("全部");
  const [clothGoods, setClothGoods] = useState<ClothGood[]>([]);
  const [myItems, setMyItems] = useState<Array<{ name: string; quantity: number; category: string; price?: number; description?: string }>>([]);
  const [npcs, setNpcs] = useState<string[]>([]);
  const [shop, setShop] = useState<{
    reputation: number;
    totalRevenue: number;
    totalSpent: number;
    candidates: ImportItem[];
    inTransit: InTransit[];
    shelf: ShelfItem[];
    receipts: Receipt[];
  } | null>(null);
  const [shelfFeedback, setShelfFeedback] = useState<Array<{ id: string; chance: number; label: string; suggestedRange: [number, number] }>>([]);
  const [listName, setListName] = useState("");
  const [listPrice, setListPrice] = useState("120");
  const [pitchNpc, setPitchNpc] = useState("");
  const [pitchText, setPitchText] = useState("");
  const [lightbox, setLightbox] = useState<LightboxPayload | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/black-market?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok || !j?.ok) {
        setMsg({ text: j?.error || "读不到黑市账本", err: true });
        return;
      }
      setCurrency(j.currency || "灵石");
      setBalance(Number(j.balance) || 0);
      setRound(Number(j.round) || 1);
      setShop(j.shop);
      if (j.shop?.formula) setFormula(j.shop.formula);
      setShelfFeedback(Array.isArray(j.shelfFeedback) ? j.shelfFeedback : []);
      setMyItems(Array.isArray(j.myItems) ? j.myItems : []);
      setClothGoods(Array.isArray(j.clothGoods) ? j.clothGoods : []);
      setNpcs(Array.isArray(j.npcs) ? j.npcs : []);
      if (j.myItems?.[0] && !listName) {
        setListName(j.myItems[0].name);
        setListPrice(String(Math.max(20, Math.round(Number(j.myItems[0].price) || 100))));
      }
      if (j.npcs?.[0] && !pitchNpc) setPitchNpc(j.npcs[0]);
    } catch {
      setMsg({ text: "网络不稳", err: true });
    }
  }, [sessionId, listName, pitchNpc]);

  useEffect(() => {
    void load();
  }, [load]);

  const callApi = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/game/world/black-market", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, ...payload }),
      });
      const j = await r.json();
      if (!r.ok || !j?.ok) {
        setMsg({ text: j?.error || "操作失败", err: true });
        return null;
      }
      setMsg({ text: String(j.msg || "已完成") });
      if (typeof j.balance === "number") setBalance(j.balance);
      if (j.shop) setShop(j.shop);
      if (Array.isArray(j.myItems)) setMyItems(j.myItems);
      if (Array.isArray(j.clothGoods)) setClothGoods(j.clothGoods);
      onBalanceChange?.();
      notifyLedgerChanged("market");
      return j;
    } catch {
      setMsg({ text: "网络不稳", err: true });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const imgOf = (name: string, cat: string) =>
    sagaId ? `/api/game/saga/${encodeURIComponent(sagaId)}/items/image?name=${encodeURIComponent(name)}&category=${encodeURIComponent(cat)}` : "";

  if (mode === "cloth-shop") {
    const cats = ["全部", "男装", "女装", "内衣/内裤", "饰品", "器具"];
    const shown = clothCat === "全部" ? clothGoods : clothGoods.filter((g) => g.subCategory === clothCat);
    const sellable = myItems.filter((i) => i.category === "clothing" || i.category === "tool");
    return (
      <div className="space-y-3 text-[#f4ead8]" data-testid="cloth-shop-view">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#6e553b] pb-2">
          <div>
            <h4 className="text-[15px] font-semibold text-[#f3d4a0]">霓裳阁 · 全品类衣铺</h4>
            <p className="text-[11px] text-[#cbb697]">覆盖男女装、内衣/内裤、饰品、器具 · 当前随身 {balance} {currency}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={clothPref}
              onChange={(e) => setClothPref(e.target.value)}
              placeholder="输入偏好：如 男装 / 蕾丝 / 器具"
              className="rounded border border-[#6e553b] bg-[#221912] px-2 py-1 text-[11.5px] text-[#f5e9d6] placeholder:text-[#8f7960]"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void callApi({ action: "clothRecommend", pref: clothPref })}
              className="rounded bg-[#9b3a2c] px-2.5 py-1 text-[11.5px] text-white hover:bg-[#b04434]"
            >
              AI 推荐选货
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {cats.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setClothCat(c)}
              className={`rounded border px-2 py-0.5 text-[11px] ${clothCat === c ? "border-[#d8a760] bg-[#d8a760] text-[#221811]" : "border-[#6e553b] bg-[#2b2017] text-[#dfcfb5]"}`}
            >
              {c}
            </button>
          ))}
        </div>

        {msg && <p role="status" className={`rounded px-2 py-1 text-[11.5px] ${msg.err ? "bg-[#5b231d] text-[#f6cdc6]" : "bg-[#243d2d] text-[#ccebd6]"}`}>{msg.text}</p>}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {shown.map((g) => (
            <div key={g.id} className="flex flex-col justify-between rounded-lg border bg-[#261c14] p-2" style={{ borderColor: RARITY_COLOR[g.rarity] || "#6e553b" }}>
              <div>
                <div className="mb-1 flex items-center justify-between text-[10px]">
                  <span className="rounded bg-[#3d2d20] px-1.5 py-0.5 text-[#ebd5b3]">{g.subCategory}</span>
                  <span style={{ color: RARITY_COLOR[g.rarity] || "#cbb697" }}>{RARITY_ZH[g.rarity] || "凡"}品</span>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <b className="truncate text-[12.5px] text-[#f7ebd8]">{g.name}</b>
                  {imgOf(g.name, "clothing") && (
                    <button
                      type="button"
                      onClick={() => setLightbox({ url: imgOf(g.name, "clothing"), title: g.name, subtitle: `${g.subCategory} · ${g.price} ${currency}`, description: g.note })}
                      className="shrink-0 text-[10px] text-[#d8a760] underline"
                    >
                      看图
                    </button>
                  )}
                </div>
                <p className="mt-1 text-[10.5px] leading-snug text-[#c5b093]">{g.note}</p>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[#f1c475]">{g.price} {currency}</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void callApi({ action: "buyCloth", goodId: g.id })}
                  className="rounded bg-[#8c5d2c] px-2 py-0.5 text-[11px] text-white hover:bg-[#a67038]"
                >
                  买下
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-[#5b4531] pt-2">
          <h5 className="mb-1.5 text-[12px] font-semibold text-[#f1c475]">出售你拥有的衣物 / 器具（6 折回收）</h5>
          {sellable.length === 0 ? (
            <p className="text-[11px] text-[#a79277]">统一物品栏暂无可售衣物或器具。</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {sellable.map((it) => (
                <button
                  key={it.name}
                  type="button"
                  disabled={busy}
                  onClick={() => void callApi({ action: "sellCloth", name: it.name })}
                  className="rounded border border-[#785e43] bg-[#302319] px-2 py-1 text-[11px] text-[#f0dec2] hover:border-[#d8a760]"
                >
                  卖 {it.name} ×{it.quantity}（约 {Math.max(10, Math.round((Number(it.price) || 80) * 0.6))}）
                </button>
              ))}
            </div>
          )}
        </div>
        <ImageLightbox item={lightbox} onClose={() => setLightbox(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-3 text-[#f4ead8]" data-testid="black-market-store-view">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#6e553b] pb-2">
        <div>
          <h4 className="text-[15px] font-semibold text-[#f0c784]">黑市摊铺 · 开店经营</h4>
          <p className="text-[11px] text-[#c7b093]">
            第 {round} 轮 · 声望 {shop?.reputation ?? 12} · 现金 {balance} {currency} · 累计营收 {shop?.totalRevenue ?? 0}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <select
            aria-label="防通胀定价公式"
            value={formula}
            onChange={(e) => setFormula(e.target.value as "conservative" | "balanced")}
            className="rounded border border-[#6e553b] bg-[#211811] px-1.5 py-0.5 text-[11px] text-[#f0dcc0]"
          >
            <option value="balanced">平衡经营公式</option>
            <option value="conservative">保守防通胀公式</option>
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() => void callApi({ action: "advanceRound" })}
            className="rounded bg-[#9b3a2c] px-2.5 py-1 text-[11px] text-white hover:bg-[#b24535]"
          >
            推进结算
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="黑市经营分区">
        {[
          { k: "import", label: `进货选货 (${shop?.candidates.length ?? 0})` },
          { k: "shelf", label: `货架寄售 (${shop?.shelf.length ?? 0})` },
          { k: "pitch", label: "随身兜售" },
          { k: "ledger", label: `账本回执 (${shop?.receipts.length ?? 0})` },
        ].map((t) => (
          <button
            key={t.k}
            type="button"
            role="tab"
            aria-selected={subTab === t.k}
            onClick={() => setSubTab(t.k as any)}
            className={`rounded border px-2.5 py-1 text-[11.5px] ${subTab === t.k ? "border-[#d8a760] bg-[#d8a760] text-[#221811] font-semibold" : "border-[#6e553b] bg-[#2b2017] text-[#dfcfb5]"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {msg && <p role="status" className={`rounded px-2 py-1 text-[11.5px] ${msg.err ? "bg-[#5b231d] text-[#f6cdc6]" : "bg-[#243d2d] text-[#ccebd6]"}`}>{msg.text}</p>}

      {subTab === "import" && (
        <div className="space-y-2.5">
          <div className="flex gap-1.5">
            <input
              type="text"
              value={intent}
              onChange={(e) => setIntent(e.target.value)}
              placeholder="输入进货意向提示词（例如：女装轻纱、玉雕器具，字数达上限也照常提交）"
              className="flex-1 rounded border border-[#6e553b] bg-[#221912] px-2.5 py-1.5 text-[12px] text-[#f6ebd8]"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void callApi({ action: "generateBatch", intent, formula })}
              className="shrink-0 rounded bg-[#8c5d2c] px-3 py-1 text-[11.5px] text-white hover:bg-[#a67038]"
            >
              生成货源
            </button>
          </div>
          {(shop?.inTransit.length ?? 0) > 0 && (
            <div className="rounded border border-[#7c613e] bg-[#2e2318] p-2 text-[11px]">
              <b className="text-[#f0c784]">在途货单：</b>
              {shop!.inTransit.map((o) => (
                <span key={o.orderId} className="mr-2 inline-block text-[#dfd0b8]">
                  {o.item.name}×{o.item.qty}（第 {o.arriveRound} 轮到达）
                </span>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(shop?.candidates || []).map((c) => (
              <div key={c.id} className="rounded-lg border bg-[#261c14] p-2.5" style={{ borderColor: RARITY_COLOR[c.rarity] || "#6e553b" }}>
                <div className="flex items-center justify-between gap-2">
                  <b className="text-[13px] text-[#f6e8d2]">{c.name} ×{c.qty}</b>
                  <span className="text-[10.5px]" style={{ color: RARITY_COLOR[c.rarity] || "#cbb697" }}>
                    {RARITY_ZH[c.rarity] || "凡"}品 · 延迟 {c.delayRounds} 轮
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#cbb697]">{c.backstory}</p>
                <p className="mt-0.5 text-[10.5px] text-[#e1c699]">{c.sellingPoint}</p>
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-[11.5px] text-[#f0c784]">
                    进价 {c.quotedCost} {currency} · 参考行情 {c.marketValue}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void callApi({ action: "orderBatch", candidateId: c.id })}
                    className="rounded bg-[#9b3a2c] px-2.5 py-0.5 text-[11px] text-white"
                  >
                    采购下单
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === "shelf" && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 rounded border border-[#6e553b] bg-[#241a13] p-2">
            <select
              aria-label="选择上架物品"
              value={listName}
              onChange={(e) => setListName(e.target.value)}
              className="rounded border border-[#6e553b] bg-[#1e150f] px-2 py-1 text-[11.5px] text-[#f5e9d6]"
            >
              {myItems.length === 0 && <option value="">背包暂无可上架物品</option>}
              {myItems.map((it) => (
                <option key={it.name} value={it.name}>{it.name} ×{it.quantity}</option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              value={listPrice}
              onChange={(e) => setListPrice(e.target.value)}
              className="w-24 rounded border border-[#6e553b] bg-[#1e150f] px-2 py-1 text-[11.5px] text-[#f5e9d6]"
              placeholder="自主定价"
            />
            <button
              type="button"
              disabled={busy || !listName}
              onClick={() => void callApi({ action: "listShelf", name: listName, askPrice: Number(listPrice) || 100, qty: 1 })}
              className="rounded bg-[#8c5d2c] px-2.5 py-1 text-[11.5px] text-white"
            >
              上架寄售
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(shop?.shelf || []).map((s) => {
              const fb = shelfFeedback.find((f) => f.id === s.id);
              return (
                <div key={s.id} className="rounded border border-[#6e553b] bg-[#261c14] p-2.5">
                  <div className="flex items-center justify-between">
                    <b className="text-[13px] text-[#f6e8d2]">{s.name} ×{s.qty}</b>
                    <span className="text-[11px] text-[#f1c475]">{s.askPrice} {currency}</span>
                  </div>
                  <p className="mt-1 text-[10.5px] text-[#cbb697]">
                    行情参考 {s.marketValue} · {fb ? `${fb.label}（预期 ${Math.round(fb.chance * 100)}%，建议 ${fb.suggestedRange[0]}–${fb.suggestedRange[1]}）` : "待评估"}
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void callApi({ action: "unlistShelf", shelfId: s.id })}
                    className="mt-2 rounded border border-[#84694d] px-2 py-0.5 text-[10.5px] text-[#dfcfb5]"
                  >
                    下架回背包
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {subTab === "pitch" && (
        <div className="space-y-2 rounded border border-[#6e553b] bg-[#241a13] p-2.5">
          <p className="text-[11px] text-[#cbb697]">NPC 会根据自身人设需求、好感信任、报价合理度与你的话术理性决策（成交/讨价还价/拒绝）。</p>
          <div className="flex flex-wrap gap-2">
            <select aria-label="选择推销对象" value={pitchNpc} onChange={(e) => setPitchNpc(e.target.value)} className="rounded border border-[#6e553b] bg-[#1e150f] px-2 py-1 text-[11.5px] text-[#f5e9d6]">
              {npcs.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <select aria-label="选择推销物品" value={listName} onChange={(e) => setListName(e.target.value)} className="rounded border border-[#6e553b] bg-[#1e150f] px-2 py-1 text-[11.5px] text-[#f5e9d6]">
              {myItems.map((it) => <option key={it.name} value={it.name}>{it.name} ×{it.quantity}</option>)}
            </select>
            <input type="number" min={1} value={listPrice} onChange={(e) => setListPrice(e.target.value)} className="w-24 rounded border border-[#6e553b] bg-[#1e150f] px-2 py-1 text-[11.5px] text-[#f5e9d6]" />
          </div>
          <input
            type="text"
            value={pitchText}
            onChange={(e) => setPitchText(e.target.value)}
            placeholder="填写推销话术（例如：这件月影纱是江南孤品，最衬你的气质）"
            className="w-full rounded border border-[#6e553b] bg-[#1e150f] px-2 py-1 text-[11.5px] text-[#f5e9d6]"
          />
          <button
            type="button"
            disabled={busy || !pitchNpc || !listName}
            onClick={() => void callApi({ action: "pitchNpc", npc: pitchNpc, name: listName, askPrice: Number(listPrice) || 100, pitchText })}
            className="rounded bg-[#9b3a2c] px-3 py-1 text-[11.5px] text-white"
          >
            当面推销
          </button>
        </div>
      )}

      {subTab === "ledger" && (
        <div className="space-y-1.5">
          {(shop?.receipts || []).length === 0 ? (
            <p className="text-[11px] text-[#a79277]">尚无成交回执。上架货品并点击「推进结算」即可看到自动成交记录与主线伏笔。</p>
          ) : (
            [...(shop?.receipts || [])].reverse().map((r) => (
              <div key={r.id} className="rounded border border-[#5f4933] bg-[#261c14] p-2 text-[11.5px]">
                <div className="flex items-center justify-between">
                  <b className="text-[#f1c475]">第 {r.round} 轮 · {r.note}</b>
                  <span className="text-[#8edab8]">+{r.soldPrice} {currency}</span>
                </div>
                {r.hook && <p className="mt-0.5 text-[10.5px] text-[#d5be9e]">伏笔：{r.hook}</p>}
              </div>
            ))
          )}
        </div>
      )}

      <ImageLightbox item={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}
