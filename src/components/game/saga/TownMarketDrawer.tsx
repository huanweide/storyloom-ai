"use client";

/**
 * TownMarketDrawer —— 沙盒真人店长商店（v3.90.0 · 对照斯瑞 3 张参考图重构）
 *
 * 告别满屏黑表格！始终保持：
 *   - 全屏实景背景可见（不再盖死背景与店长）
 *   - 右侧永远驻留：本人实时状态卡 + 真人店长固定真卡（沈老三 / 陆九爷 / 柳姨）+ 生效交易 Buff 与契约
 *   - 左侧干净 1–5 菜单：1商品货架（轻量浮层） / 2与店长谈话 / 3交涉·威胁·谈生意 / 4本店特色玩法 / 5出去走街
 *   - 底部自由 LLM 对话条：真正注入全裸/口球/分腿器/境界/关系轴，由 LLM 自由推演并通过 <world_patch> 真实回写！
 */
import { useCallback, useEffect, useState } from "react";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";

type MarketTab = "shop" | "erotic" | "black" | "slave";
type PanelMode = "goods" | "talk" | "deal" | "play";

interface ShopGood { id: string; name: string; grade: string; buyPrice: number; effectivePrice: number; appliedBuffLabel?: string | null; sellPrice: number; unit: string; note: string; owned: number }
interface PropGood { id: string; name: string; price: number; effectivePrice: number; appliedBuffLabel?: string | null; heat: number; tag: string; note: string; owned: boolean; restraint?: string; wearSlot?: string }
interface ForSaleSlave { name: string; title: string; role: string; bio: string; price: number; taming: number; pride: number; trait: string; avatarUrl: string }
interface SellablePrisoner { name: string; branded: boolean; sellPrice: number; taming: number; pride: number; despair: number }
interface ShopBuffView { id: string; shopkeeper: string; label: string; discountPct: number; freeNext: boolean; expiresRound?: number }
interface ContractView { id: string; withNpc: string; terms: string; owedBy: string; round: number }
interface MarketData {
  me: string;
  round: number;
  wallet: { amount: number; currency: string };
  attitude: { enforcementAttention: number; levelLabel: string };
  shopGoods: ShopGood[];
  blackGoods: PropGood[];
  eroticGoods: PropGood[];
  forSaleSlaves: ForSaleSlave[];
  sellablePrisoners: SellablePrisoner[];
  ownedProps: string[];
  shopBuffs: ShopBuffView[];
  tradeContracts: ContractView[];
  meStats: { corruption: number; sexPartners: number; exposureCount: number; lastNote?: string };
  meTags: string[];
}

const KEEPER_META: Record<MarketTab, { name: string; glyph: string; title: string; role: string; bg: string; venue: string }> = {
  shop: { name: "沈老三", glyph: "沈", title: "回春堂掌柜", role: "商业街 · 双向买卖 / 讲价", bg: "/game/ward/shop-apothecary.jpg", venue: "shop" },
  erotic: { name: "柳姨", glyph: "柳", title: "幽阁掌柜", role: "黑市情趣铺 · 器具与暗室试戴", bg: "/game/ward/blackmarket-alley.jpg", venue: "erotic" },
  black: { name: "陆九爷", glyph: "陆", title: "黑门牙人", role: "黑市 · 禁制毒散 / 道具", bg: "/game/ward/blackmarket-alley.jpg", venue: "blackmarket" },
  slave: { name: "陆九爷", glyph: "陆", title: "黑门牙人", role: "奴隶市场 · 买入进牢 / 烙印出售", bg: "/game/ward/blackmarket-alley.jpg", venue: "blackmarket" },
};

function KeeperAvatar({ url, glyph, name }: { url: string; glyph: string; name: string }) {
  const [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); }, [url]);
  return (
    <div style={{ height: 96, position: "relative", border: "1px solid #6b5338", backgroundColor: "#2d2017", backgroundImage: "radial-gradient(circle at 50% 35%,#5c422f,#221812)", display: "flex", alignItems: "center", justifyContent: "center", color: "#f3d5a8", fontSize: 30, fontWeight: 700, overflow: "hidden" }}>
      <span>{glyph}</span>
      {!bad && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={name} onError={() => setBad(true)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: "center top" }} />
      )}
    </div>
  );
}

export function TownMarketDrawer({
  sessionId,
  sagaId,
  initialTab = "shop",
  onClose,
  onChanged,
}: {
  sessionId: string;
  sagaId?: string;
  initialTab?: MarketTab;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [tab, setTab] = useState<MarketTab>(initialTab);
  const [mode, setMode] = useState<PanelMode>("goods");
  const [data, setData] = useState<MarketData | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [talkText, setTalkText] = useState("");
  const [reply, setReply] = useState<{ who: string; text: string; notes: string[] } | null>(null);

  useEffect(() => {
    document.body.classList.add("tm-panel-open");
    return () => { document.body.classList.remove("tm-panel-open"); };
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/town-market?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setMsg({ text: j?.error || "打开商店失败", err: true }); return; }
      setData(j as MarketData);
    } catch {
      setMsg({ text: "网络不稳，读取商店失败", err: true });
    }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);

  const act = async (op: string, name: string) => {
    if (busy) return;
    setBusy(`${op}:${name}`);
    setMsg(null);
    try {
      const r = await fetch("/api/game/world/town-market", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, op, name }),
      });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setMsg({ text: j?.error || "操作未成", err: true }); return; }
      setMsg({ text: String(j.msg || "已完成") });
      await load();
      onChanged?.();
      notifyLedgerChanged("market");
    } catch {
      setMsg({ text: "网络不稳，操作未完成", err: true });
    } finally {
      setBusy("");
    }
  };

  const keeper = KEEPER_META[tab];
  const talkToKeeper = async (overrideText?: string) => {
    const say = String(overrideText ?? talkText).trim();
    if (!say || busy) return;
    setBusy("talk");
    setMsg(null);
    try {
      const r = await fetch("/api/game/world/town", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, venue: keeper.venue, target: keeper.name, text: say }),
      });
      const j = await r.json();
      if (!r.ok || !j?.ok) { setMsg({ text: j?.error || "交谈未成", err: true }); return; }
      setReply({
        who: keeper.name,
        text: String(j.reply || ""),
        notes: Array.isArray(j.appliedNotes) ? j.appliedNotes : [],
      });
      setTalkText("");
      await load();
      onChanged?.();
      notifyLedgerChanged("market");
    } catch {
      setMsg({ text: "网络不稳，交谈未完成", err: true });
    } finally {
      setBusy("");
    }
  };

  const cur = data?.wallet.currency || "灵石";
  const resolvedSagaId = sagaId || "";
  const avatarOf = (name: string) => resolvedSagaId
    ? `/api/game/saga/${encodeURIComponent(resolvedSagaId)}/characters/avatar?name=${encodeURIComponent(name)}`
    : "";

  const activeBuffs = (data?.shopBuffs || []).filter((b) => b.shopkeeper === keeper.name || b.shopkeeper === "*");
  const activeContracts = (data?.tradeContracts || []).filter((c) => c.withNpc === keeper.name);

  return (
    <div className="tm-drawer" style={{ position: "fixed", inset: 0, zIndex: 1860, backgroundColor: "#120e0b", display: "grid", gridTemplateRows: "40px 1fr", gridTemplateColumns: "1fr 236px", gridTemplateAreas: '"top right" "stage right"', color: "#f3e7d3", fontFamily: 'Georgia, "Songti SC", "Microsoft YaHei", serif' }}>
      {/* 顶部羊皮纸金铆钉状态栏 */}
      <header className="tm-top" style={{ gridArea: "top", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 14px", backgroundColor: "#e2cda8", backgroundImage: "linear-gradient(180deg,#efe0c2,#d4bd97)", color: "#2b1e14", borderBottom: "2px solid #2b211a", fontWeight: 700, fontSize: 12.5 }}>
        <span>
          {tab === "shop" ? "商业街 · 回春堂" : tab === "erotic" ? "黑市 · 幽阁情趣铺" : tab === "black" ? "黑市 · 禁忌暗铺" : "黑市 · 奴隶市场"}
          {data && <span style={{ marginLeft: 12, fontWeight: 500 }}>钱囊：{data.wallet.amount} {cur} ｜ 执法关注：{data.attitude.enforcementAttention}（{data.attitude.levelLabel}）</span>}
        </span>
        <button type="button" onClick={onClose} style={{ padding: "3px 12px", backgroundColor: "#3a271b", color: "#f6e4c4", border: "1px solid #7a5c3c", cursor: "pointer", fontSize: 12 }}>出去 · 回城镇 ✕</button>
      </header>

      {/* 主舞台：实景背景 + 左 1-5 菜单 + 中央轻量浮层 + 底部自由 LLM 交互条 */}
      <section style={{ gridArea: "stage", position: "relative", minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", overflow: "hidden", backgroundColor: "#14100d" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={keeper.bg} alt={`${keeper.name}店铺实景`} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: 0.62, pointerEvents: "none" }} />
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "linear-gradient(90deg,rgba(14,10,8,0.82) 0%,rgba(14,10,8,0.38) 42%,rgba(14,10,8,0.52) 100%),linear-gradient(180deg,rgba(12,9,7,0.45) 0%,rgba(12,9,7,0.18) 55%,rgba(12,9,7,0.92) 100%)" }} />

        {/* 店铺切换短条 */}
        <div style={{ position: "relative", zIndex: 2, display: "flex", gap: 6, padding: "10px 14px 0", flexWrap: "wrap", alignItems: "center" }}>
          {([
            ["shop", "回春堂 · 沈老三"],
            ["erotic", "幽阁情趣铺 · 柳姨"],
            ["black", "黑市禁忌 · 陆九爷"],
            ["slave", "奴隶市场 · 陆九爷"],
          ] as Array<[MarketTab, string]>).map(([id, label]) => (
            <button key={id} type="button" onClick={() => { setTab(id); setMode("goods"); setMsg(null); setReply(null); }} style={{ padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer", border: tab === id ? "1.5px solid #f2b48f" : "1px solid #8a6c48", backgroundColor: tab === id ? "#8c3326" : "#1c1510", color: tab === id ? "#fff4ee" : "#e8d5b8" }}>
              {label}
            </button>
          ))}
        </div>

        {/* 中区：左侧 1–5 简洁菜单 + 中间轻量浮层 */}
        <div style={{ position: "relative", zIndex: 2, flex: 1, minHeight: 0, display: "flex", gap: 14, padding: "12px 14px 8px", alignItems: "flex-start" }}>
          <nav aria-label="店内动作" style={{ width: 214, flex: "none", display: "flex", flexDirection: "column", gap: 8 }}>
            {([
              ["goods", "商", "1. 看商品货架", "浮层展开，不遮店长"],
              ["talk", "谈", `2. 与${keeper.name}谈话`, "正常交互 · 传音有认知"],
              ["deal", "议", "3. 交涉 / 谈生意", "威压/讲价/立约真改价"],
              ["play", "趣", "4. 本店特色玩法", tab === "erotic" ? "当场试戴 · 状态同步" : "验货 / 暗查 / 特色"],
            ] as Array<[PanelMode, string, string, string]>).map(([m, ico, label, sub]) => (
              <button key={m} type="button" onClick={() => { setMode(m); setMsg(null); }} style={{ display: "flex", alignItems: "center", gap: 9, padding: "9px 11px", backgroundColor: mode === m ? "#6e2920" : "#1a130f", border: mode === m ? "1.5px solid #f3c486" : "1.5px solid #967244", color: "#f5e2c4", fontSize: 12.5, fontWeight: 700, textAlign: "left", cursor: "pointer" }}>
                <span style={{ width: 26, height: 26, flex: "none", display: "flex", alignItems: "center", justifyContent: "center", border: "1px solid #c5975e", backgroundColor: "#332216", color: "#f6d79f", fontSize: 13 }}>{ico}</span>
                <span>{label}<small style={{ display: "block", fontSize: 10, fontWeight: 400, color: "#cfb796", marginTop: 1 }}>{sub}</small></span>
              </button>
            ))}
            <button type="button" onClick={() => void talkToKeeper("我转身推门出去走街，按此刻真实的衣着与身体状态行动。")} style={{ display: "flex", alignItems: "center", gap: 9, padding: "9px 11px", backgroundColor: "#1b1714", border: "1.5px solid #6e6254", color: "#e8dac6", fontSize: 12.5, fontWeight: 700, textAlign: "left", cursor: "pointer" }}>
              <span style={{ width: 26, height: 26, flex: "none", display: "flex", alignItems: "center", justifyContent: "center", border: "1px solid #9c8870", backgroundColor: "#2a231e", color: "#e8dac6", fontSize: 13 }}>出</span>
              <span>5. 带状态出门走街<small style={{ display: "block", fontSize: 10, fontWeight: 400, color: "#c2b29d", marginTop: 1 }}>由 LLM 自由推演所遇之事</small></span>
            </button>
          </nav>

          {/* 中央轻量浮层（只占中间，不盖死右栏与四周实景） */}
          <div style={{ flex: 1, maxWidth: 680, maxHeight: "100%", overflowY: "auto", backgroundColor: "#16110e", border: "1.5px solid #7d6140", padding: 12 }}>
            {msg && (
              <div style={{ marginBottom: 8, padding: "7px 10px", backgroundColor: msg.err ? "#4b1f1a" : "#162d24", borderLeft: `3px solid ${msg.err ? "#e07a66" : "#69b092"}`, fontSize: 12 }}>
                {msg.text}
              </div>
            )}

            {!data ? (
              <div style={{ color: "#d1ba9c", fontSize: 12.5 }}>正在翻开账册…</div>
            ) : mode === "deal" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 12.5 }}>
                <div style={{ color: "#f5cf93", fontWeight: 700 }}>与{keeper.name}自由交涉（结果不写死，全由 LLM 按境界/关系/状态自由裁定）</div>
                <p style={{ color: "#c9b59d", fontSize: 12, margin: 0 }}>点下面任意一条填入底部输入框（你可以随意改写），若{keeper.name}真的答应，优惠/免费/契约会自动写进右栏并立刻改价：</p>
                {[
                  [`我压低声音，释放自身气息与境界威压，问${keeper.name}这批货能不能便宜些。`, "威压施压 / 威胁"],
                  [`我和${keeper.name}摆事实谈笔长线买卖，问多买或常来能不能给个熟客折扣。`, "谈生意 / 讲价"],
                  [`我凑近柜台低声道：“若肯把价钱免了或给我下次免费，我答应你一个条件，或者今晚……”`, "交换条件 / 肉偿立约"],
                  [`我请${keeper.name}看一眼我此刻的狼狈模样，问能不能顺手给我披件衣裳或解开身上的东西。`, "求助解除束缚 / 借衣服"],
                ].map(([txt, label]) => (
                  <button key={label} type="button" onClick={() => setTalkText(txt)} style={{ textAlign: "left", padding: "8px 10px", backgroundColor: "#241b15", border: "1px solid #7d6140", color: "#f1dfc4", cursor: "pointer", fontSize: 12 }}>
                    <b>{label}</b><span style={{ display: "block", color: "#bfa98f", fontSize: 11, marginTop: 2 }}>{txt}</span>
                  </button>
                ))}
              </div>
            ) : mode === "talk" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 12.5 }}>
                <div style={{ color: "#f5cf93", fontWeight: 700 }}>{keeper.name} · {keeper.title}</div>
                <p style={{ color: "#d4c0a8", lineHeight: 1.65, margin: 0 }}>
                  {keeper.role}。你此刻身上的衣着、口球、分腿器、堕落值与既往契约都会真实带进对话；在底部直接打字即可自由推演。
                </p>
                {activeContracts.length > 0 && (
                  <div style={{ padding: "8px 10px", backgroundColor: "#2d1a1f", border: "1px solid #9e5364", fontSize: 12 }}>
                    <b style={{ color: "#ffb8c8" }}>记着的活跃契约：</b>
                    {activeContracts.map((c) => <div key={c.id} style={{ marginTop: 3 }}>· {c.terms}（第 {c.round} 轮）</div>)}
                  </div>
                )}
              </div>
            ) : mode === "play" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 12.5 }}>
                <div style={{ color: "#f5cf93", fontWeight: 700 }}>{keeper.name} · 本店特色玩法</div>
                {tab === "erotic" ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
                    {data.eroticGoods.map((g) => (
                      <div key={g.id} style={{ border: "1px solid #6b453c", backgroundColor: "#221714", padding: 10, display: "flex", flexDirection: "column", gap: 5 }}>
                        <b style={{ color: "#f6dfbe" }}>{g.name} <small style={{ color: "#eaab9b", fontWeight: 400 }}>[{g.tag}]</small></b>
                        <span style={{ fontSize: 11.5, color: "#cbb59d" }}>{g.note}</span>
                        {(g.restraint || g.wearSlot) && (
                          <button type="button" disabled={!!busy} onClick={() => void act("erotic_try", g.name)} style={{ marginTop: 3, padding: "5px 8px", backgroundColor: "#5c2a42", border: "1px solid #cf7ba3", color: "#fff0f7", cursor: "pointer", fontSize: 11.5 }}>
                            当场试戴（真实写入 attire）
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                    <button type="button" onClick={() => setTalkText(`我请${keeper.name}让开半步，想进店后暗室歇息或私下交易。`)} style={{ textAlign: "left", padding: "8px 10px", backgroundColor: "#241b15", border: "1px solid #7d6140", color: "#f1dfc4", cursor: "pointer", fontSize: 12 }}>
                      <b>借店后暗室 / 私下验货</b><span style={{ display: "block", color: "#bfa98f", fontSize: 11 }}>填入底部对话，让 LLM 决定店长允不允与发生了什么</span>
                    </button>
                    <button type="button" onClick={() => setTalkText(`我靠在柜边低声问${keeper.name}，最近城里有没有什么见不得光的新风声或悬赏。`)} style={{ textAlign: "left", padding: "8px 10px", backgroundColor: "#241b15", border: "1px solid #7d6140", color: "#f1dfc4", cursor: "pointer", fontSize: 12 }}>
                      <b>打听地下风声 / 悬赏</b><span style={{ display: "block", color: "#bfa98f", fontSize: 11 }}>记忆自动蒸馏进封装胶囊，不占主正文</span>
                    </button>
                  </div>
                )}
              </div>
            ) : tab === "shop" ? (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, backgroundColor: "#16110e" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #6b5338", color: "#e5c89f", textAlign: "left" }}>
                    <th style={{ padding: "6px 4px" }}>货物</th>
                    <th>说明</th>
                    <th>实价（买）</th>
                    <th>持有</th>
                    <th>收价（40%）</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {data.shopGoods.map((g) => {
                    const pay = g.effectivePrice;
                    const short = data.wallet.amount < pay;
                    return (
                      <tr key={g.id} style={{ borderBottom: "1px dashed #3d3024" }}>
                        <td style={{ padding: "8px 4px", fontWeight: 700 }}>{g.name}</td>
                        <td style={{ color: "#cfb99d", fontSize: 11.5 }}>{g.note}</td>
                        <td>
                          {pay < g.buyPrice ? <><s style={{ color: "#9c8a75", marginRight: 4 }}>{g.buyPrice}</s><b style={{ color: "#9fe2c2" }}>{pay}</b></> : pay} {cur}
                        </td>
                        <td style={{ color: g.owned > 0 ? "#a4dec6" : "#b5a087" }}>{g.owned}</td>
                        <td style={{ color: "#f0cc96" }}>{g.sellPrice}</td>
                        <td>
                          <button type="button" disabled={!!busy || short} onClick={() => void act("shop_buy", g.name)} style={{ padding: "3px 8px", marginRight: 4, backgroundColor: short ? "#3f2c27" : "#8c3426", border: `1px solid ${short ? "#7e5e54" : "#d47966"}`, color: short ? "#dfd0c1" : "#fff", cursor: short ? "not-allowed" : "pointer", fontSize: 11.5 }}>买1</button>
                          <button type="button" disabled={!!busy || g.owned <= 0} onClick={() => void act("shop_sell", g.name)} style={{ padding: "3px 8px", backgroundColor: g.owned <= 0 ? "#2b2926" : "#295744", border: `1px solid ${g.owned <= 0 ? "#665e55" : "#69b092"}`, color: g.owned <= 0 ? "#d2c5b6" : "#eafff5", cursor: g.owned <= 0 ? "not-allowed" : "pointer", fontSize: 11.5 }}>卖1</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : tab === "erotic" || tab === "black" ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 9 }}>
                {(tab === "erotic" ? data.eroticGoods : data.blackGoods).map((g) => {
                  const pay = g.effectivePrice;
                  const short = !g.owned && data.wallet.amount < pay;
                  const op = tab === "erotic" ? "erotic_buy" : "black_buy";
                  return (
                    <div key={g.id} style={{ border: "1px solid #6b453c", backgroundColor: "#221714", padding: 10, display: "flex", flexDirection: "column", gap: 5 }}>
                      <div style={{ fontWeight: 700, color: "#f6dfbe", fontSize: 12.5 }}>
                        {g.name} <small style={{ fontWeight: 400, color: "#eaab9b", fontSize: 10.5 }}>[{g.tag}]</small>
                      </div>
                      <div style={{ fontSize: 11.5, color: "#d4bfa6", lineHeight: 1.45, flex: 1 }}>{g.note}</div>
                      <div style={{ fontSize: 11.5, color: "#f5cc8f" }}>
                        {pay < g.price ? <><s style={{ color: "#9c8a75", marginRight: 4 }}>{g.price}</s><b style={{ color: "#9fe2c2" }}>{pay}</b></> : pay} {cur}
                      </div>
                      <div style={{ display: "flex", gap: 4 }}>
                        <button type="button" disabled={!!busy || g.owned || short} onClick={() => void act(op, g.name)} style={{ flex: 1, padding: "4px 6px", fontSize: 11, backgroundColor: g.owned ? "#295744" : short ? "#3f2e29" : "#8c3326", border: `1px solid ${g.owned ? "#69b092" : short ? "#82645a" : "#d97a68"}`, color: short ? "#e5d3c2" : "#fff", cursor: g.owned ? "default" : short ? "not-allowed" : "pointer" }}>
                          {g.owned ? "已入手" : short ? "灵石不足" : "买下"}
                        </button>
                        {tab === "erotic" && (g.restraint || g.wearSlot) && (
                          <button type="button" disabled={!!busy} onClick={() => void act("erotic_try", g.name)} style={{ padding: "4px 6px", fontSize: 11, backgroundColor: "#5c2a42", border: "1px solid #cf7ba3", color: "#fff", cursor: "pointer" }}>试戴</button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <section>
                  <h4 style={{ margin: "0 0 6px", color: "#e5c89f", fontSize: 12.5 }}>待售真人奴隶（买下直接押入暗牢）</h4>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
                    {data.forSaleSlaves.map((s) => {
                      const short = data.wallet.amount < s.price;
                      return (
                        <div key={s.name} style={{ border: "1px solid #6b5338", backgroundColor: "#201914", padding: 10, display: "flex", flexDirection: "column", gap: 4 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: 12.5 }}>
                            <span>{s.name} <small style={{ fontWeight: 400, color: "#cfb798" }}>· {s.title}</small></span>
                            <span style={{ color: "#f5cc8f" }}>{s.price} {cur}</span>
                          </div>
                          <div style={{ fontSize: 11.5, color: "#d4c0a8" }}>{s.bio || s.role}</div>
                          <button type="button" disabled={!!busy || short} onClick={() => void act("slave_buy", s.name)} style={{ marginTop: 3, padding: "4px 8px", fontSize: 11.5, backgroundColor: short ? "#3f2e29" : "#8c3326", border: `1px solid ${short ? "#82645a" : "#d97a68"}`, color: short ? "#e5d3c2" : "#fff", cursor: short ? "not-allowed" : "pointer" }}>
                            {short ? `灵石不足（需 ${s.price}）` : "买下押入暗牢"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
                <section>
                  <h4 style={{ margin: "0 0 6px", color: "#e5c89f", fontSize: 12.5 }}>在押可转卖（须先热铁烙印）</h4>
                  {data.sellablePrisoners.length === 0 ? (
                    <div style={{ color: "#bfa98f", fontSize: 12 }}>暗牢暂无在押他人。</div>
                  ) : (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
                      {data.sellablePrisoners.map((p) => (
                        <div key={p.name} style={{ border: "1px solid #6b5338", backgroundColor: "#201914", padding: 10 }}>
                          <b>{p.name}</b> <span style={{ color: p.branded ? "#9fd3be" : "#e9a899", fontSize: 11 }}>{p.branded ? "已烙印" : "未烙印"}</span>
                          <div style={{ fontSize: 11, color: "#cfb99f", margin: "3px 0" }}>估价 +{p.sellPrice} {cur}</div>
                          <button type="button" disabled={!!busy || !p.branded} onClick={() => void act("slave_sell", p.name)} style={{ width: "100%", padding: "4px 6px", fontSize: 11, backgroundColor: p.branded ? "#295744" : "#3a322c", border: `1px solid ${p.branded ? "#69b092" : "#78695b"}`, color: "#f4ece2", cursor: p.branded ? "pointer" : "not-allowed" }}>
                            {p.branded ? "挂牌出售" : "缺热铁烙印"}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>

        {/* 底部常驻自由 LLM 对话条 */}
        <div style={{ position: "relative", zIndex: 2, margin: "0 14px 10px", padding: "9px 12px", backgroundColor: "#14100d", border: "1.5px solid #9f7948", display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 12, lineHeight: 1.55, color: "#efe2ce", minHeight: 22 }}>
            {reply ? (
              <>
                <b style={{ color: "#f5cf93" }}>{reply.who}：</b>{reply.text}
                {reply.notes.length > 0 && (
                  <span style={{ marginLeft: 8, fontSize: 11, color: "#9fe2c2" }}>[{reply.notes.join(" · ")}]</span>
                )}
              </>
            ) : (
              <span style={{ color: "#c9b59d" }}>
                直接对 <b>{keeper.name}</b> 说话/谈价/威胁/求助（店长能看见你真实衣着与束缚状态；留白自由推演，不套固定剧本）。
              </span>
            )}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); void talkToKeeper(); }} style={{ display: "flex", gap: 8 }}>
            <input
              value={talkText}
              onChange={(e) => setTalkText(e.target.value)}
              maxLength={200}
              disabled={busy === "talk"}
              placeholder={data?.meTags.includes("口球") ? "口球堵嘴中：输入你真正想表达的意思（会转成呜咽信号）…" : `对${keeper.name}说话（例：便宜两成，不然… / 若肯免费我答应你一件事）`}
              style={{ flex: 1, padding: "7px 10px", backgroundColor: "#0d0a08", border: "1px solid #6e5539", color: "#f8efdf", fontSize: 12.5, outline: "none" }}
            />
            <button type="submit" disabled={busy === "talk" || !talkText.trim()} style={{ padding: "7px 14px", backgroundColor: talkText.trim() ? "#8f3527" : "#4a2a23", border: "1px solid #d67663", color: "#f5e6d3", fontSize: 12, fontWeight: 600, cursor: talkText.trim() ? "pointer" : "not-allowed", whiteSpace: "nowrap" }}>
              {busy === "talk" ? "推演中…" : "发送"}
            </button>
          </form>
        </div>
      </section>

      {/* 最右侧常驻：本人状态卡 + 当前真人店长固定真卡 + 交易 Buff 与契约 */}
      <aside style={{ gridArea: "right", backgroundColor: "#d8c09a", backgroundImage: "linear-gradient(180deg,#e7d5b4,#c8ac82)", borderLeft: "2px solid #2b211a", color: "#2a1e14", padding: 10, display: "flex", flexDirection: "column", gap: 9, overflowY: "auto" }}>
        {data && (
          <div style={{ border: "2px solid #4a3522", backgroundColor: "#221a14", color: "#f5e6cf", padding: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 4 }}>{data.me}（本人此刻）</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 4 }}>
              {(data.meTags.length ? data.meTags : ["着装正常"]).map((t) => (
                <span key={t} style={{ fontSize: 10.5, padding: "1px 6px", backgroundColor: t === "着装正常" ? "#2e4439" : "#7c2c24", color: "#fff2ea", border: "1px solid #b58d58" }}>{t}</span>
              ))}
            </div>
            <div style={{ fontSize: 10.5, color: "#dfcba9" }}>堕落 {data.meStats.corruption} · 性爱人数 {data.meStats.sexPartners} · 露出 {data.meStats.exposureCount}</div>
          </div>
        )}

        <div style={{ border: "2px solid #4a3522", backgroundColor: "#f5ebd7", padding: 5 }}>
          <KeeperAvatar url={avatarOf(keeper.name)} glyph={keeper.glyph} name={keeper.name} />
          <div style={{ textAlign: "center", marginTop: 5, fontSize: 11 }}>
            <strong style={{ display: "block", fontSize: 13 }}>{keeper.name}</strong>
            <small style={{ color: "#543e29" }}>{keeper.title}</small>
          </div>
        </div>

        <div style={{ fontSize: 11, fontWeight: 700, color: "#4a331f" }}>生效优惠 / 契约</div>
        {activeBuffs.length === 0 && activeContracts.length === 0 ? (
          <div style={{ padding: "6px 8px", backgroundColor: "#eee0c6", border: "1px solid #8a6e4d", fontSize: 11, color: "#4f3a25" }}>
            暂无优惠。点左侧「3. 交涉/谈生意」和{keeper.name}谈成后会自动挂在这里并改价。
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            {activeBuffs.map((b) => (
              <div key={b.id} style={{ padding: "5px 7px", backgroundColor: "#214635", border: "1px solid #69b092", color: "#e5fff2", fontSize: 11 }}>
                ✓ {b.label}{b.freeNext ? "（一次核销）" : b.expiresRound ? `（至第${b.expiresRound}轮）` : ""}
              </div>
            ))}
            {activeContracts.map((c) => (
              <div key={c.id} style={{ padding: "5px 7px", backgroundColor: "#4f2530", border: "1px solid #c97589", color: "#ffe1e8", fontSize: 11 }}>
                ! 契约：{c.terms}
              </div>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}
