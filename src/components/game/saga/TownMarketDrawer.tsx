"use client";

/**
 * TownMarketDrawer —— 城镇统一沙盒商铺面板（v3.92.0）
 *
 * 商业街 / 茶摊 / 剑斋 / 行商杂货 / 幽阁 / 黑门暗铺 / 奴隶市场 100% 同款布局：
 *   - 实景背景 + 左简洁菜单 + 中央浮层 + 右驻 1:1 完整头像掌柜与同行状态
 *   - 药铺可治疗、茶摊售战斗增益茶饮、剑斋可邀掌柜同行、行囊支持使用与随市价倒卖
 *   - 全程去多余括号、去工程词
 */
import { useCallback, useEffect, useState } from "react";
import { CaptiveCounter } from "./CaptiveCounter";
import { notifyLedgerChanged, onLedgerChanged } from "@/core/game/ledger-bus";
import { BlackMarketStoreView } from "./BlackMarketStoreView";
import { ScenePlayBar } from "./ScenePlayBar";

export type MarketTab = "shop" | "tea" | "sword" | "merchant" | "cloth" | "erotic" | "black" | "slave";
type PanelMode = "goods" | "bag" | "talk" | "deal" | "manage" | "openstore";

interface DynGood {
  id: string; name: string; category: string; basePrice: number; buyPrice: number; effectivePrice: number;
  sellPrice: number; trend: "up" | "down" | "flat"; note: string; owned: number;
  useEffect?: { kind: string; label: string; value: number };
}
interface BagEntry { name: string; count: number; sellPrice: number; trend: "up" | "down" | "flat"; useLabel: string | null }
interface PropGood { id: string; name: string; price: number; effectivePrice: number; heat: number; tag: string; note: string; owned: boolean; restraint?: string; wearSlot?: string; rareDrop?: boolean }
interface ForSaleSlave { name: string; title: string; role: string; bio: string; price: number; avatarUrl: string }
interface SellablePrisoner { name: string; branded: boolean; sellPrice: number }
interface ShopBuffView { id: string; shopkeeper: string; label: string; discountPct: number; freeNext?: boolean; remainingUses?: number; expiresRound?: number; note?: string }
interface ContractView { id: string; withNpc: string; terms: string; owedBy?: "player" | "npc"; status?: "active" | "fulfilled" | "broken"; round?: number }
interface ShopView {
  shopId: "shop" | "erotic" | "black";
  name: string;
  managerName: string;
  ownerName: string;
  stockTheme: string;
  stockThemeLabel: string;
  buyPrice: number;
  vacant: boolean;
  ownedByMe: boolean;
}
interface MarketData {
  me: string;
  round: number;
  wallet: { amount: number; currency: string };
  attitude: { enforcementAttention: number };
  dynGoods: DynGood[];
  bagList: BagEntry[];
  partyMembers: string[];
  partyBuffs: Array<{ id: string; label: string; uses: number }>;
  blackGoods: PropGood[];
  eroticGoods: PropGood[];
  eroticDrop: PropGood | null;
  forSaleSlaves: ForSaleSlave[];
  sellablePrisoners: SellablePrisoner[];
  shopBuffs: ShopBuffView[];
  tradeContracts: ContractView[];
  meStats: { corruption: number; sexPartners: number; exposureCount: number };
  meTags: string[];
  shops: ShopView[];
  managerCandidates: Array<{ name: string; isSelf: boolean }>;
  stockThemes: Array<{ id: string; label: string }>;
}

import { wardImage, type WardLight } from "./ward-art";
const TAB_VENUE: Record<MarketTab, string> = {
  shop: "shop", tea: "shop", sword: "shop", merchant: "shop", cloth: "shop",
  erotic: "erotic", black: "blackmarket", slave: "blackmarket",
};
const TREND_BADGE: Record<string, { text: string; color: string }> = {
  up: { text: "涨", color: "#f09c8a" },
  down: { text: "跌", color: "#8edab8" },
  flat: { text: "平", color: "#cbbba6" },
};

function SquareAvatar({ url, name }: { url: string; name: string }) {
  const [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); }, [url]);
  return (
    <div style={{ width: "100%", aspectRatio: "1 / 1", maxHeight: 204, position: "relative", border: "1px solid #6b5338", backgroundColor: "#2d2017", backgroundImage: "radial-gradient(circle at 50% 35%,#5c422f,#221812)", display: "flex", alignItems: "center", justifyContent: "center", color: "#f3d5a8", fontSize: 36, fontWeight: 700, overflow: "hidden" }}>
      <span>{(name || "?").slice(0, 1)}</span>
      {!bad && url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={name} onError={() => setBad(true)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 16%" }} />
      )}
    </div>
  );
}

export function TownMarketDrawer({townPlace,
  sessionId,
  sagaId,
  light,
  initialTab = "shop",
  onClose,
  onChanged,
  onOpenNpc,
}: {
  sessionId: string;
  sagaId?: string;
  light: WardLight;townPlace?:string;
  initialTab?: MarketTab;
  onClose: () => void;
  onChanged?: () => void;
  onOpenNpc?: (name: string) => void;
}) {
  const [tab, setTab] = useState<MarketTab>(initialTab);
  const [mode, setMode] = useState<PanelMode>("goods");
  const [data, setData] = useState<MarketData | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [talkText, setTalkText] = useState("");
  const [reply, setReply] = useState<{ who: string; text: string; notes: string[] } | null>(null);
  const [newName, setNewName] = useState("");

  useEffect(() => {
    document.body.classList.add("tm-panel-open");
    return () => { document.body.classList.remove("tm-panel-open"); };
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/town-market?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setMsg({ text: j?.error || "打不开铺子", err: true }); return; }
      setData(j as MarketData);
    } catch {
      setMsg({ text: "网络不稳", err: true });
    }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (tab !== "black" && tab !== "slave") return;
    return onLedgerChanged(d => { if (d.source === "interact") void load(); });
  }, [load, tab]);

  const act = async (payload: Record<string, unknown>, key: string) => {
    if (busy) return;
    setBusy(key);
    setMsg(null);
    try {
      const r = await fetch("/api/game/world/town-market", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, ...payload }),
      });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setMsg({ text: j?.error || "未成", err: true }); return; }
      setMsg({ text: String(j.msg || "已完成") });
      await load();
      onChanged?.();
      notifyLedgerChanged("market");
    } catch {
      setMsg({ text: "网络不稳", err: true });
    } finally {
      setBusy("");
    }
  };

  const managedShopId: "shop" | "erotic" | "black" = (tab === "erotic" || tab === "black") ? tab : tab === "slave" ? "black" : "shop";
  const shop = data?.shops.find((s) => s.shopId === managedShopId) || null;
  const keeperName = tab === "tea"
    ? "周伯"
    : tab === "sword"
      ? "陆青砚"
      : (shop?.vacant ? "" : (shop?.managerName || (tab === "erotic" ? "柳姨" : tab === "black" || tab === "slave" ? "陆九爷" : "沈老三")));
  const titleLabel = tab === "tea" ? "周伯茶摊" : tab === "sword" ? "青砚剑斋" : tab === "merchant" ? "行商百货" : tab === "cloth" ? "霓裳阁 · 衣铺" : tab === "slave" ? "奴隶市场" : (shop?.name || "商铺");
  const isInParty = Boolean(keeperName && data?.partyMembers.includes(keeperName));

  const talkToKeeper = async (overrideText?: string) => {
    const say = String(overrideText ?? talkText).trim();
    if (!say || busy || !keeperName) return;
    setBusy("talk");
    setMsg(null);
    try {
      const r = await fetch("/api/game/world/town", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, venue: TAB_VENUE[tab], target: keeperName, text: say }),
      });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setMsg({ text: j?.error || "未应声", err: true }); return; }
      setReply({ who: keeperName, text: String(j.reply || ""), notes: Array.isArray(j.appliedNotes) ? j.appliedNotes : [] });
      setTalkText("");
      await load();
      onChanged?.();
      notifyLedgerChanged("market");
    } catch {
      setMsg({ text: "网络不稳", err: true });
    } finally {
      setBusy("");
    }
  };

  const cur = data?.wallet.currency || "灵石";
  const avatarOf = (name: string) => sagaId && name ? `/api/game/saga/${encodeURIComponent(sagaId)}/characters/avatar?name=${encodeURIComponent(name)}` : "";
  const activeBuffs = (data?.shopBuffs || []).filter((b) => b.shopkeeper === keeperName || b.shopkeeper === "*");
  const activeContracts = (data?.tradeContracts || []).filter((c) => c.withNpc === keeperName);

  const visibleDynGoods = (data?.dynGoods || []).filter((g) => {
    if (tab === "shop") return g.category === "medicine";
    if (tab === "tea") return g.category === "tea";
    if (tab === "sword") return g.category === "weapon";
    return true;
  });

  return (
    <div className="tm-drawer" data-light={light} style={{ position: "fixed", inset: 0, zIndex: 1860, backgroundColor: "#120e0b", display: "grid", gridTemplateRows: "46px 1fr", gridTemplateColumns: "1fr 276px", gridTemplateAreas: '"top right" "stage right"', color: "#f3e7d3", fontFamily: 'Georgia, "Songti SC", "Microsoft YaHei", serif' }}>
      <header className="tm-top" style={{ gridArea: "top", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 18px", backgroundColor: "#e2cda8", backgroundImage: "linear-gradient(180deg,#efe0c2,#d4bd97)", color: "#2b1e14", borderBottom: "2px solid #2b211a", fontWeight: 700, fontSize: 14.5 }}>
        <span>{titleLabel}　{data ? `钱囊 ${data.wallet.amount} ${cur}　关注 ${data.attitude.enforcementAttention}` : ""}</span>
        <button type="button" onClick={onClose} style={{ padding: "5px 14px", backgroundColor: "#3a271b", color: "#f6e4c4", border: "1px solid #7a5c3c", cursor: "pointer", fontSize: 13.5 }}>出去 ✕</button>
      </header>

      <section style={{ gridArea: "stage", position: "relative", minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", overflow: "hidden", backgroundColor: "#14100d" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={wardImage(tab, light)} alt={titleLabel} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: 1, filter: light === "night" ? "brightness(1.32)" : "brightness(1.08)", pointerEvents: "none" }} />
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "linear-gradient(180deg,#29170925,transparent 45%,#29170933)" }} />

        <div style={{ position: "relative", zIndex: 2, display: "flex", gap: 8, padding: "12px 16px 0", flexWrap: "wrap" }}>
          {([
            ["shop", data?.shops.find((s) => s.shopId === "shop")?.name || "回春堂"],
            ["tea", "周伯茶摊"],
            ["sword", "青砚剑斋"],
            ["merchant", "行商百货"],
            ["cloth", "霓裳阁 · 衣铺"],
            ["erotic", data?.shops.find((s) => s.shopId === "erotic")?.name || "幽阁"],
            ["black", data?.shops.find((s) => s.shopId === "black")?.name || "黑门暗铺"],
            ["slave", "奴隶市场"],
          ] as Array<[MarketTab, string]>).filter(([id])=>!townPlace||initialTab===id).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={id === tab} onClick={() => { setTab(id); setMode("goods"); setMsg(null); setReply(null); }} style={{ padding: "7px 14px", fontSize: 13.5, fontWeight: 600, cursor: "pointer", border: tab === id ? "1.5px solid #f2b48f" : "1px solid #8a6c48", backgroundColor: tab === id ? "#8c3326" : "#1c1510", color: tab === id ? "#fff4ee" : "#e8d5b8" }}>
              <img alt="" src={wardImage(id, "badge")} width={22} height={22} style={{display:"inline-block",verticalAlign:"middle",marginRight:6,borderRadius:"50%"}} />{label}
            </button>
          ))}
        </div>

        <div style={{ position: "relative", zIndex: 2, flex: 1, minHeight: 0, display: "flex", gap: 16, padding: "14px 16px 10px", alignItems: "flex-start" }} className="ward-stock">
          <nav aria-label="铺内" style={{ width: 192, flex: "none", display: "flex", flexDirection: "column", gap: 8 }}>
            <button type="button" aria-pressed={mode === "goods"} onClick={() => { setMode("goods"); setMsg(null); }} style={{ padding: "11px 14px", backgroundColor: mode === "goods" ? "#6e2920" : "#1a130f", border: mode === "goods" ? "1.5px solid #f3c486" : "1.5px solid #967244", color: "#f5e2c4", fontSize: 14.5, fontWeight: 700, textAlign: "left", cursor: "pointer" }}>货架</button>
            <button type="button" aria-pressed={mode === "bag"} onClick={() => { setMode("bag"); setMsg(null); }} style={{ padding: "11px 14px", backgroundColor: mode === "bag" ? "#6e2920" : "#1a130f", border: mode === "bag" ? "1.5px solid #f3c486" : "1.5px solid #967244", color: "#f5e2c4", fontSize: 14.5, fontWeight: 700, textAlign: "left", cursor: "pointer" }}>随身行囊</button>
            {tab === "shop" && (
              <button type="button" disabled={!!busy} onClick={() => void act({ op: "heal_service" }, "heal")} style={{ padding: "11px 14px", backgroundColor: "#1d352a", border: "1.5px solid #69b092", color: "#e8fff3", fontSize: 14.5, fontWeight: 700, textAlign: "left", cursor: "pointer" }}>掌柜治疗 · 35</button>
            )}
            {(tab === "sword" || (keeperName && keeperName !== data?.me)) && (
              <button type="button" disabled={!!busy || !keeperName} onClick={() => void act({ op: isInParty ? "leave_party" : "invite_party", name: keeperName }, "party")} style={{ padding: "11px 14px", backgroundColor: isInParty ? "#3a2520" : "#22303c", border: isInParty ? "1.5px solid #c97589" : "1.5px solid #6FB3D2", color: "#f2f6fa", fontSize: 14.5, fontWeight: 700, textAlign: "left", cursor: "pointer" }}>
                {isInParty ? "请其离队" : "邀其同行"}
              </button>
            )}
            <button type="button" aria-pressed={mode === "deal"} onClick={() => { setMode("deal"); setMsg(null); }} style={{ padding: "11px 14px", backgroundColor: mode === "deal" ? "#6e2920" : "#1a130f", border: mode === "deal" ? "1.5px solid #f3c486" : "1.5px solid #967244", color: "#f5e2c4", fontSize: 14.5, fontWeight: 700, textAlign: "left", cursor: "pointer" }}>议价交涉</button>
            {(tab === "shop" || tab === "erotic" || tab === "black") && (
              <button type="button" aria-pressed={mode === "manage"} onClick={() => { setMode("manage"); setMsg(null); }} style={{ padding: "11px 14px", backgroundColor: mode === "manage" ? "#6e2920" : "#1a130f", border: mode === "manage" ? "1.5px solid #f3c486" : "1.5px solid #967244", color: "#f5e2c4", fontSize: 14.5, fontWeight: 700, textAlign: "left", cursor: "pointer" }}>
                {shop?.ownedByMe ? "掌铺经营" : "盘下此铺"}
              </button>
            )}
            {tab === "black" && (
              <button type="button" data-testid="black-openstore-btn" aria-pressed={mode === "openstore"} onClick={() => { setMode("openstore"); setMsg(null); }} style={{ padding: "11px 14px", backgroundColor: mode === "openstore" ? "#6e2920" : "#221810", border: mode === "openstore" ? "1.5px solid #f3c486" : "1.5px solid #c99958", color: "#f8dfc0", fontSize: 14.5, fontWeight: 700, textAlign: "left", cursor: "pointer" }}>
                开店经营
              </button>
            )}
          </nav>

          <div style={{ flex: 1, minWidth: 0, maxWidth: 880, maxHeight: "100%", overflowY: "auto", backgroundColor: "#16110e", border: "1.5px solid #7d6140", padding: 15 }}>
            {msg && <div style={{ marginBottom: 10, padding: "9px 12px", backgroundColor: msg.err ? "#4b1f1a" : "#162d24", borderLeft: `3px solid ${msg.err ? "#e07a66" : "#69b092"}`, fontSize: 13.5 }}>{msg.text}</div>}

            {(tab === "black" || tab === "slave") && mode === "goods" && (
              <CaptiveCounter key={sessionId} sessionId={sessionId} disabled={!!busy}/>
            )}
            {tab === "cloth" && mode === "goods" ? (
              <BlackMarketStoreView sessionId={sessionId} sagaId={sagaId} mode="cloth-shop" onBalanceChange={() => { void load(); onChanged?.(); }} />
            ) : tab === "black" && mode === "openstore" ? (
              <BlackMarketStoreView sessionId={sessionId} sagaId={sagaId} mode="black-store" onBalanceChange={() => { void load(); onChanged?.(); }} />
            ) : !data ? (
              <div style={{ color: "#d1ba9c", fontSize: 14 }}>翻开账册…</div>
            ) : mode === "bag" ? (
              data.bagList.length === 0 ? (
                <div style={{ color: "#c2ae94", fontSize: 14 }}>行囊空着。</div>
              ) : (
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, backgroundColor: "#16110e" }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid #6b5338", color: "#e5c89f", textAlign: "left" }}>
                      <th style={{ padding: "8px 6px" }}>物件</th><th>数量</th><th>效果</th><th>市价</th><th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.bagList.map((b) => {
                      const tr = TREND_BADGE[b.trend];
                      return (
                        <tr key={b.name} style={{ borderBottom: "1px dashed #3d3024" }}>
                          <td style={{ padding: "10px 6px", fontWeight: 700 }}>{b.name}</td>
                          <td>{b.count}</td>
                          <td style={{ color: "#b7dbc9", fontSize: 13 }}>{b.useLabel || "可倒卖"}</td>
                          <td><span style={{ color: "#f0cc96" }}>{b.sellPrice}</span> <span style={{ color: tr.color, fontSize: 12.5 }}>{tr.text}</span></td>
                          <td>
                            {b.useLabel && <button type="button" disabled={!!busy} onClick={() => void act({ op: "use_item", name: b.name }, `u:${b.name}`)} style={{ padding: "5px 11px", marginRight: 6, backgroundColor: "#295744", border: "1px solid #69b092", color: "#eafff5", cursor: "pointer", fontSize: 13 }}>使用</button>}
                            <button type="button" disabled={!!busy} onClick={() => void act({ op: "dyn_sell", name: b.name, keeper: keeperName }, `ds:${b.name}`)} style={{ padding: "5px 11px", backgroundColor: "#5c4324", border: "1px solid #d4a66a", color: "#fff", cursor: "pointer", fontSize: 13 }}>卖出</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )
            ) : mode === "manage" && shop ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 12.5 }}>
                <div style={{ color: "#f5cf93", fontWeight: 700 }}>{shop.name}</div>
                <div style={{ color: "#d4c0a8" }}>主营：{shop.stockThemeLabel} ｜ {shop.ownedByMe ? "归你名下" : `收购价 ${shop.buyPrice} ${cur}`}</div>
                {shop.vacant && (
                  <div style={{ padding: 8, backgroundColor: "#3a221d", border: "1px solid #c05e4d", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span>掌柜空缺</span>
                    <button type="button" disabled={!!busy} onClick={() => void act({ op: "replace_manager", shopId: shop.shopId }, "rep")} style={{ padding: "4px 10px", backgroundColor: "#8c3326", border: "1px solid #e4a892", color: "#fff", cursor: "pointer" }}>另聘掌柜</button>
                  </div>
                )}
                {!shop.ownedByMe ? (
                  <button type="button" disabled={!!busy || data.wallet.amount < shop.buyPrice} onClick={() => void act({ op: "buy_shop", shopId: shop.shopId }, "buy_shop")} style={{ alignSelf: "flex-start", padding: "7px 14px", backgroundColor: data.wallet.amount < shop.buyPrice ? "#3f2c27" : "#295744", border: "1px solid #69b092", color: "#fff", cursor: "pointer" }}>
                    买下此铺 · {shop.buyPrice} {cur}
                  </button>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                    <div style={{ display: "flex", gap: 7 }}>
                      <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={16} placeholder="新招牌名" style={{ flex: 1, padding: "6px 9px", backgroundColor: "#0d0a08", border: "1px solid #6e5539", color: "#f8efdf" }} />
                      <button type="button" disabled={!!busy || !newName.trim()} onClick={() => { void act({ op: "rename_shop", shopId: shop.shopId, name: newName }, "ren"); setNewName(""); }} style={{ padding: "6px 12px", backgroundColor: "#8c3326", border: "1px solid #d47966", color: "#fff", cursor: "pointer" }}>改名</button>
                    </div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <span style={{ width: 64, color: "#d4c0a8" }}>进货方向</span>
                      <select value={shop.stockTheme} onChange={(e) => void act({ op: "set_theme", shopId: shop.shopId, theme: e.target.value }, "theme")} style={{ flex: 1, padding: "6px 8px", backgroundColor: "#1d1714", color: "#f4e3c8", border: "1px solid #7d6140" }}>
                        {data.stockThemes.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                      </select>
                    </div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <span style={{ width: 64, color: "#d4c0a8" }}>坐堂掌柜</span>
                      <select value={shop.managerName} onChange={(e) => void act({ op: "set_manager", shopId: shop.shopId, managerName: e.target.value }, "mgr")} style={{ flex: 1, padding: "6px 8px", backgroundColor: "#1d1714", color: "#f4e3c8", border: "1px solid #7d6140" }}>
                        {data.managerCandidates.map((c) => <option key={c.name} value={c.name}>{c.name}{c.isSelf ? " · 亲自坐堂" : ""}</option>)}
                      </select>
                    </div>
                  </div>
                )}
              </div>
            ) : mode === "deal" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {[
                  [`释放气息威压，问${keeperName || "掌柜"}这批货能不能让价。`, "威压议价"],
                  [`谈笔长线买卖，问多买能否给熟客折扣。`, "熟客讲价"],
                  [`若肯免这一回或留个便宜，我答应你一个条件。`, "立约交换"],
                  [`请${keeperName || "掌柜"}借一件外袍或解开身上的东西。`, "借衣解缚"],
                ].map(([txt, label]) => (
                  <button key={label} type="button" onClick={() => setTalkText(txt)} style={{ textAlign: "left", padding: "8px 10px", backgroundColor: "#241b15", border: "1px solid #7d6140", color: "#f1dfc4", cursor: "pointer", fontSize: 12.5 }}>
                    <b>{label}</b>
                  </button>
                ))}
              </div>
            ) : (tab === "shop" || tab === "tea" || tab === "sword" || tab === "merchant") ? (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, backgroundColor: "#16110e" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #6b5338", color: "#e5c89f", textAlign: "left" }}>
                    <th style={{ padding: "8px 6px" }}>货物</th><th>功用</th><th>买价</th><th>行情</th><th>持有</th><th>收价</th><th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleDynGoods.map((g) => {
                    const pay = g.effectivePrice;
                    const short = data.wallet.amount < pay;
                    const tr = TREND_BADGE[g.trend];
                    return (
                      <tr key={g.id} style={{ borderBottom: "1px dashed #3d3024" }}>
                        <td style={{ padding: "10px 6px", fontWeight: 700 }}>{g.name}</td>
                        <td style={{ color: "#cfb99d", fontSize: 13 }}>{g.useEffect?.label || g.note}</td>
                        <td>
                          {pay < g.buyPrice ? (
                            <><s style={{ color: "#9c8a75", marginRight: 4 }}>{g.buyPrice}</s><b style={{ color: "#9fe2c2" }}>{pay}</b></>
                          ) : pay > g.buyPrice ? (
                            <><s style={{ color: "#9c8a75", marginRight: 4 }}>{g.buyPrice}</s><b style={{ color: "#ff9b8a" }}>{pay}</b></>
                          ) : pay}
                        </td>
                        <td style={{ color: tr.color, fontSize: 13, fontWeight: 700 }}>{tr.text}</td>
                        <td>{g.owned}</td>
                        <td style={{ color: "#f0cc96" }}>{g.sellPrice}</td>
                        <td>
                          <button type="button" disabled={!!busy || short} onClick={() => void act({ op: "dyn_buy", name: g.name, keeper: keeperName }, `db:${g.id}`)} style={{ padding: "5px 11px", marginRight: 6, backgroundColor: short ? "#3f2c27" : "#8c3426", border: `1px solid ${short ? "#7e5e54" : "#d47966"}`, color: "#fff", cursor: "pointer", fontSize: 13 }}>买</button>
                          <button type="button" disabled={!!busy || g.owned <= 0} onClick={() => void act({ op: "dyn_sell", name: g.name, keeper: keeperName }, `ds:${g.id}`)} style={{ padding: "5px 11px", backgroundColor: g.owned <= 0 ? "#2b2926" : "#5c4324", border: "1px solid #d4a66a", color: "#fff", cursor: "pointer", fontSize: 13 }}>卖</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : tab === "erotic" || tab === "black" ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 11 }}>
                {(tab === "erotic"
                  ? data.eroticGoods
                  : [...data.blackGoods, ...(data.eroticDrop ? [data.eroticDrop] : [])]).map((g) => {
                  const pay = g.effectivePrice;
                  const short = !g.owned && data.wallet.amount < pay;
                  const op = g.rareDrop ? "black_buy" : tab === "erotic" ? "erotic_buy" : "black_buy";
                  return (
                    <div key={g.id} style={{ border: "1px solid #6b453c", backgroundColor: "#221714", padding: 12, display: "flex", flexDirection: "column", gap: 7 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                        <b style={{ color: "#f6dfbe", fontSize: 14.5 }}>{g.name}</b>
                        {g.rareDrop && <span style={{ fontSize: 11, color: "#f3c486", border: "1px solid #a87b46", padding: "1px 6px", whiteSpace: "nowrap" }}>本轮偶得</span>}
                      </div>
                      <div style={{ fontSize: 13, color: "#d4bfa6", lineHeight: 1.5, flex: 1 }}>{g.note}</div>
                      <div style={{ fontSize: 13, color: "#f5cc8f" }}>
                        {pay < g.price ? (
                          <><s style={{ color: "#9c8a75", marginRight: 4 }}>{g.price}</s><b style={{ color: "#9fe2c2" }}>{pay}</b></>
                        ) : pay > g.price ? (
                          <><s style={{ color: "#9c8a75", marginRight: 4 }}>{g.price}</s><b style={{ color: "#ff9b8a" }}>{pay}</b></>
                        ) : pay} {cur}
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button type="button" disabled={!!busy || g.owned || short} onClick={() => void act({ op, name: g.name }, g.id)} style={{ flex: 1, padding: "6px 8px", fontSize: 13, backgroundColor: g.owned ? "#295744" : short ? "#3f2e29" : "#8c3326", border: `1px solid ${g.owned ? "#69b092" : short ? "#82645a" : "#d97a68"}`, color: "#fff", cursor: "pointer" }}>{g.owned ? "已入手" : "买下"}</button>
                        {tab === "erotic" && (g.restraint || g.wearSlot) && (
                          <button type="button" disabled={!!busy} onClick={() => void act({ op: "erotic_try", name: g.name }, `t:${g.id}`)} style={{ padding: "6px 9px", fontSize: 13, backgroundColor: "#5c2a42", border: "1px solid #cf7ba3", color: "#fff", cursor: "pointer" }}>试戴</button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 9 }}>
                  {data.forSaleSlaves.map((s) => {
                    const short = data.wallet.amount < s.price;
                    return (
                      <div key={s.name} style={{ border: "1px solid #6b5338", backgroundColor: "#201914", padding: 10, display: "flex", gap: 9 }}>
                        <div style={{ width: 68, flex: "none" }}><SquareAvatar url={s.avatarUrl} name={s.name} /></div>
                        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}><b>{s.name}</b><span style={{ color: "#f5cc8f" }}>{s.price} {cur}</span></div>
                          <div style={{ fontSize: 11, color: "#d4c0a8", lineHeight: 1.4 }}>{s.bio || s.role}</div>
                          <button type="button" disabled={!!busy || short} onClick={() => void act({ op: "slave_buy", name: s.name }, `sb:${s.name}`)} style={{ marginTop: "auto", padding: "4px 8px", fontSize: 11.5, backgroundColor: short ? "#3f2e29" : "#8c3326", border: `1px solid ${short ? "#82645a" : "#d97a68"}`, color: "#fff", cursor: "pointer" }}>买下</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {data.sellablePrisoners.length > 0 && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
                    {data.sellablePrisoners.map((p) => (
                      <div key={p.name} style={{ border: "1px solid #6b5338", backgroundColor: "#201914", padding: 10 }}>
                        <b>{p.name}</b> <span style={{ color: p.branded ? "#9fd3be" : "#e9a899", fontSize: 11 }}>{p.branded ? "已烙印" : "未烙印"}</span>
                        <div style={{ fontSize: 11, color: "#cfb99f", margin: "3px 0" }}>+{p.sellPrice} {cur}</div>
                        <button type="button" disabled={!!busy || !p.branded} onClick={() => void act({ op: "slave_sell", name: p.name }, `ss:${p.name}`)} style={{ width: "100%", padding: "4px 6px", fontSize: 11, backgroundColor: p.branded ? "#295744" : "#3a322c", border: `1px solid ${p.branded ? "#69b092" : "#78695b"}`, color: "#f4ece2", cursor: "pointer" }}>{p.branded ? "出售" : "须先烙印"}</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 宽幅同源推演区（移出右侧 250px 窄栏，占满左侧 ~960px 宽幅：单行选项、输入框无截断） */}
        <div style={{ position: "relative", zIndex: 2, margin: "0 16px 12px", maxHeight:"34%", overflowY:"auto", flexShrink:0 }}>
          <ScenePlayBar
            sessionId={sessionId}
            tone="paper"
            backdropImage={wardImage(tab, light)}
            target={keeperName || undefined}
            townScene={!!townPlace} sceneLabel={townPlace||titleLabel}
            quickPrompts={
              keeperName
                ? [`试探${keeperName}口风`, `强硬压价交易`, `当场动手抢劫`, `在附近街角四处逛逛`]
                : ["在附近街角四处逛逛", "打听这间铺子的主人去向", "搜寻店里值钱的东西"]
            }
            placeholder="承接上文自由推演（讨价/溢价/立约/威胁夺铺/开打，原文直通主正文）…"
            onTurnDone={() => {
              onChanged?.();
              notifyLedgerChanged("market");
              void load();
            }}
          />
        </div>
      </section>

      <aside style={{ gridArea: "right", backgroundColor: "#d8c09a", backgroundImage: "linear-gradient(180deg,#e7d5b4,#c8ac82)", borderLeft: "2px solid #2b211a", color: "#2a1e14", padding: 12, display: "flex", flexDirection: "column", gap: 10, overflowY: "auto" }}>
        {data && (
          <div onClick={() => onOpenNpc?.(data.me)} title="点开角色卡查看声望、堕落与记忆" style={{ border: "2px solid #4a3522", backgroundColor: "#221a14", color: "#f5e6cf", padding: 10, cursor: onOpenNpc ? "pointer" : "default" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}>
              <b style={{ fontSize: 14.5 }}>{data.me}</b>
              <span style={{ fontSize: 11.5, color: "#cbb79a" }}>此刻状态</span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 6 }}>
              {(data.meTags.length ? data.meTags : ["衣冠齐整"]).map((t) => (
                <span key={t} style={{ fontSize: 12, padding: "2px 7px", backgroundColor: t === "衣冠齐整" ? "#2e4439" : "#7c2c24", color: "#fff2ea", border: "1px solid #b58d58" }}>{t}</span>
              ))}
            </div>
            <div style={{ fontSize: 11.5, color: "#b9a78e" }}>点此打开角色卡</div>
          </div>
        )}

        <div style={{ border: "2px solid #4a3522", backgroundColor: "#f5ebd7", padding: 6, cursor: keeperName && onOpenNpc ? "pointer" : "default" }} onClick={() => { if (keeperName && onOpenNpc) onOpenNpc(keeperName); }} title="点开查看掌柜角色卡与记忆">
          <SquareAvatar url={avatarOf(keeperName)} name={keeperName || "空"} />
          <div style={{ textAlign: "center", marginTop: 6, fontSize: 12.5 }}>
            <strong style={{ display: "block", fontSize: 15 }}>{keeperName || "掌柜空缺"}</strong>
            <small style={{ color: "#543e29", fontSize: 12 }}>{titleLabel}</small>
          </div>
        </div>

        {data && data.partyMembers.length > 0 && (
          <div style={{ padding: "7px 9px", backgroundColor: "#22303c", border: "1px solid #6FB3D2", color: "#e6f3fa", fontSize: 12.5 }}>
            同行：{data.partyMembers.join("、")}
          </div>
        )}
        {data && data.partyBuffs.map((b) => (
          <div key={b.id} style={{ padding: "7px 9px", backgroundColor: "#214635", border: "1px solid #69b092", color: "#e5fff2", fontSize: 12.5 }}>
            {b.label}
          </div>
        ))}
        {activeBuffs.map((b) => {
          const isMarkup = b.discountPct < 0;
          const pctAbs = Math.abs(b.discountPct);
          const barW = Math.min(100, b.freeNext ? 100 : Math.max(12, pctAbs));
          const leftRounds = b.expiresRound && data?.round ? Math.max(0, b.expiresRound - data.round) : null;
          return (
            <div key={b.id} style={{ padding: "8px 9px", backgroundColor: isMarkup ? "#471e19" : "#2d2a18", border: `1px solid ${isMarkup ? "#d96c5f" : "#c9a45f"}`, color: "#fff3d6", fontSize: 12.5, display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <b style={{ fontSize: 12 }}>{b.label}</b>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: isMarkup ? "#ffb2a6" : "#9fe2c2" }}>
                  {b.freeNext ? "免费" : isMarkup ? `溢价 +${pctAbs}%` : `降价 -${pctAbs}%`}
                </span>
              </div>
              <div style={{ height: 5, backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 2, overflow: "hidden" }}>
                <div style={{ width: `${barW}%`, height: "100%", backgroundColor: isMarkup ? "#e06c5f" : "#69b092", transition: "width 0.3s" }} />
              </div>
              <div style={{ fontSize: 10.5, color: "#d8c4a6", display: "flex", justifyContent: "space-between" }}>
                <span>{b.remainingUses != null ? `剩 ${b.remainingUses} 次` : "不限次"}</span>
                <span>{leftRounds != null ? `余 ${leftRounds} 轮` : "持续生效"}</span>
              </div>
            </div>
          );
        })}
        {activeContracts.map((c) => {
          const stLabel = c.status === "fulfilled" ? "已兑现" : c.status === "broken" ? "已违约" : "生效中";
          const stColor = c.status === "fulfilled" ? "#9fe2c2" : c.status === "broken" ? "#ff9b8a" : "#f5cf93";
          return (
            <div key={c.id} style={{ padding: "8px 9px", backgroundColor: "#4f2530", border: "1px solid #c97589", color: "#ffe1e8", fontSize: 12.5, display: "flex", flexDirection: "column", gap: 3 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11 }}>
                <span>{c.owedBy === "npc" ? `${c.withNpc}欠你` : `你欠${c.withNpc}`}</span>
                <b style={{ color: stColor }}>{stLabel}</b>
              </div>
              <div style={{ lineHeight: 1.45 }}>{c.terms}</div>
            </div>
          );
        })}
      </aside>
    </div>
  );
}
