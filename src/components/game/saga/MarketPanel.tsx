"use client";
/**
 * 坊市街面（v3.66.0 · 左转）· 右侧书口独立入口，只此一处。
 *
 * 玩家看到的只有街面上真有的东西：
 *   - 摊上今日的价签（货名、品级、整数单价、掌柜一句）
 *   - 街边招工短笺（活计、工钱、找谁）
 *   - 街口闲话（听来的、真发生的）
* 幕后那些系数与开关都不出现在这里：没有选年景的卡，
* 没有「开市」「盘点」按钮，没有价梯表与指数。
*/
import { formatCalendarDay } from "@/core/game/world-clock";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { DistrictBuildingId } from "@/core/game/district";
import { WardCluster } from "./WardCluster";
import { MerchantPanel } from "./MerchantPanel";
import { DungeonPanel } from "./DungeonPanel";

type Props = {
  sessionId: string | null;
  onChanged?: () => void;
  /** v3.67.0：短笺上的活计点了就去任务区找对接人谈（任务区由页面宿主打开） */
  onGoTasks?: (taskId?: string) => void;
};

type StreetTag = { name: string; unit: string; grade: string; price: number; line: string };
type StreetJob = { id: string; title: string; pay: number; line: string; intent: string };
type StreetView = {
  started: boolean;
  day: number;
  wallet: number;
  currency: string;
  walletLine: string;
  tags: StreetTag[];
  jobs: StreetJob[];
  gossip: string[];
};

export function MarketPanel({ sessionId, onGoTasks }: Props) {
  const [view, setView] = useState<StreetView | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  // v3.84.0：坊市先是一座建筑群——默认站在街区里看屋宇；点集市才走进摊棚，点行商街/暗牢则推门进各自的屋。
  const [insideMarket, setInsideMarket] = useState(false);
  const [merchantOpen, setMerchantOpen] = useState(false);
  const [dungeonOpen, setDungeonOpen] = useState(false);
  /** 暗牢是从街区直接推门，还是从行商街巷尾暗门进去——出来时回原来的地方 */
  const [dungeonBack, setDungeonBack] = useState<"ward" | "merchant">("ward");

  const load = useCallback(async () => {
    if (!sessionId) return;
    try {
      const r = await fetch(`/api/game/world/market?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" }).then((x) => x.json());
      if (r?.ok) { setView(r.view); setErr(""); } else setErr(String(r?.error || "坊市还没开门"));
    } catch { setErr("街上没取到——稍后再看"); }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);

  const lookAround = async () => {
    if (busy) return;
    setBusy(true);
    await load();
    setBusy(false);
  };

  const enterBuilding = useCallback((id: DistrictBuildingId) => {
    if (id === "market") { setInsideMarket(true); return; }
    if (id === "merchant-street") { setMerchantOpen(true); return; }
    if (id === "dungeon") { setDungeonBack("ward"); setDungeonOpen(true); }
    // 尚未开张的屋（status=sealed）按钮本身已禁用；将来新增的建筑在这里接上即可。
  }, []);

  if (!insideMarket) {
    return (
      <>
        <WardCluster onEnter={enterBuilding} />
        {merchantOpen && typeof document !== "undefined" && createPortal(
          <div className="ward-layer">
            <MerchantPanel
              sessionId={sessionId || ""}
              onClose={() => setMerchantOpen(false)}
              onOpenDungeon={() => { setDungeonBack("merchant"); setMerchantOpen(false); setDungeonOpen(true); }}
            />
          </div>,
          document.body,
        )}
        {dungeonOpen && typeof document !== "undefined" && createPortal(
          <DungeonPanel
            sessionId={sessionId || ""}
            onClose={() => {
              setDungeonOpen(false);
              if (dungeonBack === "merchant") setMerchantOpen(true);
            }}
          />,
          document.body,
        )}
      </>
    );
  }

  return (
    <div className="mk-root" role="dialog" aria-label="坊市街面" data-testid="market-panel">
      <button type="button" className="ward-back" onClick={() => setInsideMarket(false)} aria-label="返回坊市建筑群">‹ 返回坊市建筑群</button>
      <div className="mk-head">
        <div>
          <p className="mk-kicker">坊市 · 街面</p>
          <h3 className="mk-title">今日赶集</h3>
        </div>
        <button type="button" className="mk-refresh" disabled={busy} onClick={() => void lookAround()}>
          {busy ? "……" : "四处看看"}
        </button>
      </div>

      {err && <p className="mk-err" role="alert">{err}</p>}
      {!view && !err && <p className="mk-dim">正在赶集…</p>}

      {view && (
        <>
          <p className="mk-purse">
            钱囊 <b>{view.wallet} {view.currency}</b>
            <span>{formatCalendarDay(view.day)}</span>
          </p>

          <section className="mk-sec" aria-label="摊货">
            <h4>摊上今日的价</h4>
            <ul className="mk-tags">
              {view.tags.map((t) => (
                <li key={t.name} className="mk-tag">
                  <span className="mk-tag-name">{t.name}</span>
                  <span className="mk-tag-grade">{t.grade}</span>
                  <b className="mk-tag-price">{t.price}<small> {view.currency}/{t.unit}</small></b>
                  <span className="mk-tag-line">{t.line}</span>
                </li>
              ))}
            </ul>
            <p className="mk-foot">价签写多少就是多少——掌柜不还价，谁也改不了价。</p>
          </section>

          <section className="mk-sec" aria-label="招工短笺">
            <h4>街边招工短笺</h4>
            {view.jobs.length === 0 ? (
              <p className="mk-dim">今天招工的告示都揭走了，明日请早。</p>
            ) : (
              <div className="mk-jobs">
                {view.jobs.map((j) => (
                  <article key={j.id} className="mk-job" data-intent={j.intent}>
                    <div className="mk-job-head">
                      <b>{j.title}</b>
                      <span className="mk-job-pay">{j.pay} {view.currency}</span>
                    </div>
                    <p>{j.line}</p>
                    {onGoTasks && (
                      <button type="button" className="mk-job-go" onClick={() => onGoTasks(`work:${j.id}`)}>
                        去打工 <span aria-hidden="true">›</span>
                      </button>
                    )}
                  </article>
                ))}
              </div>
            )}
            <p className="mk-foot">想接哪份活，点「去打工」到任务区和对接人当面谈；街口悬赏也在任务区。</p>
            {onGoTasks && (
              <button type="button" className="mk-tasks-go" onClick={() => onGoTasks()}>去任务区看看悬赏 <span aria-hidden="true">›</span></button>
            )}
          </section>

          <section className="mk-sec" aria-label="街口闲话">
            <h4>街口闲话</h4>
            <ul className="mk-gossip">
              {view.gossip.map((g, i) => <li key={i}>{g}</li>)}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
