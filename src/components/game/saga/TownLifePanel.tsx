"use client";

/**
 * TownLifePanel —— 市井百业 · 铺面与斗兽场的生活层舞台（v3.106.0 · M1）
 *
 * 参考听雨楼（青楼）那套「一座会过日子的楼」：
 *   - 左侧栏：八间铺面（回春堂 / 周伯茶摊 / 青砚剑斋 / 行商百货 / 霓裳阁 / 幽阁 / 黑门暗铺 / 奴隶市场）
 *     或斗兽场六区（看台 / 铁栅擂台 / 后台 / 医棚 / 账房·盘口 / 榜墙）；点谁就走过去。
 *   - 中间舞台：当前铺面/分区的名号、掌柜的性子、此刻可做；岗位能「接这班」打工；
 *     开场线索只给「开场」——可去问谁、各人只记得一点大概，后头怎么走由推演自己长（不在面板里定结局）。
 *     自己也能写一句「自开一线」；「记为了结」后街面会再长出一条新开场。
 *   - 掀摊闹事：会被当场轰出去、进一次冷脸期（过些时候才让进门）、口碑/热度与主角声望一起掉。
 *   - 右侧栏：口碑/人气（斗兽场是热度）、掌柜与场子里的人、流水与榜墙。
 *
 * 面板只做：走进、离开、换区、打工、自开/收线、闹事；买卖盘铺上台比斗仍是原面板的事，正文推演不在这里。
 */
import { formatCalendarClock } from "@/core/game/world-clock";
import {wardImage} from "./ward-art";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./TownLifePanel.module.css";
import {

  jobPayOf,
  periodLabel,
  type ArenaCard,
  type LifeJobDef,
  type LifePlot,
  type LifeZoneDef,
  type ShopDef,
  type ShopId,
  type ShopLifeState,
  type ArenaLifeState,
  type TownLifeState,
} from "@/core/game/town-life";

type Tab = "shops" | "arena";

interface ArenaDefView {
  name: string;
  keeper: string;
  keeperTitle: string;
  blurb: string;
  zones: LifeZoneDef[];
  staff: Array<{ name: string; role: string; zone: string; motif: string }>;
}

interface LifeView {
  ok: boolean;
  error?: string;
  message?: string;
  me: string;
  round: number;
  clock: { day: number; period: number };
  periodName: string;
  wageIndex: number;
  wallet: { amount: number; currency: string };
  shops: ShopDef[];
  arena: ArenaDefView;
  arenaJobs: LifeJobDef[];
  state: TownLifeState;
}

const ENTRY_LABEL: Record<string, string> = { wage: "工钱", income: "进账", reward: "线索赏", other: "杂项" };

export function TownLifePanel({
  sessionId,
  initialTab = "shops",
  initialShop = "shop",initialZone,
  onClose,
  onDraft,
}: {
  sessionId: string;
  initialTab?: Tab;
  initialShop?: ShopId;initialZone?:string;
  onClose: () => void;
  /** 「随时随地推演」才是核心：把一句要问的话/第一步带回下方正文推演（由主推演 LLM 来演） */
  onDraft?: (text: string) => void;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [shopId, setShopId] = useState<ShopId>(initialShop);
  const [view, setView] = useState<LifeView | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [flash, setFlash] = useState("");
  const [plotText, setPlotText] = useState("");
  const [draftText, setDraftText] = useState("");
  const booted = useRef(false);

  const call = useCallback(
    async (payload: Record<string, unknown>, quiet = false): Promise<LifeView | null> => {
      setBusy(String(payload.op || "op"));
      try {
        const r = await fetch("/api/game/world/town-life", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sessionId, ...payload }),
        });
        const j = (await r.json().catch(() => ({}))) as LifeView;
        if (!r.ok || !j?.ok) {
          if (!quiet) setErr(j?.error || "这会儿没应声。");
          return null;
        }
        setView(j);
        setErr("");
        if (j.message) setFlash(j.message);
        return j;
      } catch {
        if (!quiet) setErr("网络不稳，一时没应声。");
        return null;
      } finally {
        setBusy("");
      }
    },
    [sessionId],
  );

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void (async () => {
      const j = await call(initialTab === "arena" ? { op: "enter_arena" } : { op: "enter_shop", shop: initialShop }, true);
      if(j){if(initialZone)await call(initialTab==="arena"?{op:"move_arena",zone:initialZone}:{op:"move_shop",shop:initialShop,zone:initialZone});return}
      try {
        const r = await fetch(`/api/game/world/town-life?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
        const g = (await r.json().catch(() => ({}))) as LifeView;
        if (r.ok && g?.ok) {
          setView(g);
          setErr("");
        } else {
          setErr(g?.error || "翻不开百业志。");
        }
      } catch {
        setErr("翻不开百业志。");
      }
    })();
  }, [call, initialShop, initialTab, initialZone,sessionId]);

  const switchTab = useCallback(
    (next: Tab) => {
      if (busy || next === tab) return;
      setTab(next);
      setErr("");
      void call(next === "arena" ? { op: "enter_arena" } : { op: "enter_shop", shop: shopId }, true);
    },
    [busy, call, shopId, tab],
  );

  const selectShop = useCallback(
    (id: ShopId) => {
      if (busy) return;
      setShopId(id);
      setErr("");
      void call({ op: "enter_shop", shop: id });
    },
    [busy, call],
  );

  const leave = useCallback(async () => {
    if (busy) return;
    await call(tab === "arena" ? { op: "leave_arena" } : { op: "leave_shop", shop: shopId }, true);
    onClose();
  }, [busy, call, onClose, shopId, tab]);

  /** 大闹一场：先问一句，免得手滑 */
  const trouble = useCallback(() => {
    if (busy) return;
    const where = tab === "arena" ? "斗兽场" : (view?.shops.find((s) => s.id === shopId)?.name || "铺子");
    const ok = typeof window !== "undefined" ? window.confirm(`真要在${where}大闹一场？\n会被当场轰出去，一阵子进不了门；${tab === "arena" ? "场子热度" : "铺子口碑"}和你的声望都要掉。`) : true;
    if (!ok) return;
    void call({ op: "trouble", building: tab === "arena" ? "arena" : shopId });
  }, [busy, call, shopId, tab, view]);

  const submitPlot = useCallback(() => {
    const text = plotText.trim();
    if (!text || busy) return;
    setPlotText("");
    void call({ op: "new_plot", building: tab === "arena" ? "arena" : shopId, text });
  }, [busy, call, plotText, shopId, tab]);

  /** 随地推演：把这句话交回下方正文话框（面板让位，由主推演接着演）。 */
  const sendDraft = useCallback(() => {
    const text = draftText.trim();
    if (!text || !onDraft) return;
    setDraftText("");
    onDraft(text);
  }, [draftText, onDraft]);

  const shopDef = view?.shops.find((s) => s.id === shopId) || view?.shops[0] || null;
  const shopLife: ShopLifeState | null = view ? view.state.shops[(shopDef?.id || shopId) as ShopId] || null : null;
  const arenaLife: ArenaLifeState | null = view ? view.state.arena : null;
  const clockKey = view ? `${view.clock.day}:${view.clock.period}` : "";
  const cur = view?.wallet.currency || "灵石";

  const plotCard = (p: LifePlot) => {
    const done = p.status === "done";
    return (
      <article key={p.id} className={`${styles.plot}${done ? ` ${styles.plotDone}` : ""}`} data-plot={p.id}>
        <div className={styles.plotTop}>
          <b className={styles.plotTitle}>{p.title}</b>
          <span className={styles.plotGiver}>{p.giver}</span>
          <span className={styles.plotStepNum}>{done ? "已了结" : p.source === "custom" ? "自开一线" : p.source === "npc" ? "街面传来的" : "开场"}</span>
        </div>
        <p className={styles.plotOpening}>
          <span className={styles.plotOpeningTag}>开场</span>
          {p.opening}
        </p>
        {!done && (
          <>
            <p className={styles.plotRelated}>
              可去问：
              {p.related.length
                ? p.related.map((name) => (
                    <button
                      key={name}
                      type="button"
                      className={styles.askBtn}
                      data-ask-npc={name}
                      title="把这句话带回下方推演，去问她的口风"
                      onClick={() => onDraft?.(`我去找${name}问问「${p.title}」这件事的底细。`)}
                    >
                      {name}
                    </button>
                  ))
                : "说不上谁"}
              —— 各人只记得一点模糊的大概，问起来说法未必一样；要点她开口，回下方推演里说。
            </p>
            {p.hook && <p className={styles.plotStep}>引子：{p.hook}</p>}
            <button
              type="button"
              className={styles.plotBtn}
              disabled={!!busy}
              data-plot-close={p.id}
              onClick={() => void call({ op: "close_plot", plotId: p.id })}
            >
              {busy === "close_plot" ? "收线中…" : "在推演里走完了 · 记为了结"}
            </button>
          </>
        )}
      </article>
    );
  };

  const sections = (opts: {
    buildingName: string;
    stat: number;
    jobs: ReadonlyArray<LifeJobDef>;
    life: { worked: Record<string, string>; plots: LifePlot[]; events: Array<{ at: number; round: number; text: string }>; jobsDone: number };
    cardNode?: React.ReactNode;
  }) => {
    const open = opts.life.plots.filter((p) => p.status === "open");
    const done = opts.life.plots.filter((p) => p.status === "done").slice(-1);
    return (
      <>
        {opts.cardNode}
        <section className={styles.section} aria-label={`${opts.buildingName}打工`}>
          <div className={styles.secHead}>
            <h3>在这儿打一班</h3>
            <small>同一个岗位同一班次只结一次</small>
          </div>
          <div className={styles.jobs}>
            {opts.jobs.map((job) => {
              const worked = opts.life.worked[job.id] === clockKey;
              const pay = jobPayOf(job.pay, view?.wageIndex ?? 1, opts.stat);
              return (
                <article key={job.id} className={styles.job} data-job={job.id}>
                  <div className={styles.jobTop}>
                    <b className={styles.jobName}>{job.name}</b>
                    <span className={styles.jobPay}>+{pay} {cur}</span>
                  </div>
                  <p className={styles.jobLine}>{job.line}</p>
                  <button
                    type="button"
                    className={`${styles.jobBtn}${worked ? ` ${styles.jobBtnDone}` : ""}`}
                    disabled={!!busy || worked}
                    data-work-job={job.id}
                    onClick={() => void call({ op: "work", building: tab === "arena" ? "arena" : shopId, job: job.id })}
                  >
                    {worked ? "本班已做" : busy === "work" ? "上手干活…" : "接这班"}
                  </button>
                </article>
              );
            })}
          </div>
        </section>

        <section className={styles.section} aria-label={`${opts.buildingName}开场线索`}>
          <div className={styles.secHead}>
            <h3>开场线索</h3>
            <small>只给开场 · 后头怎么走由推演自己长 · 走完了记为了结</small>
          </div>
          {open.length === 0 && done.length === 0 ? (
            <p className={styles.empty}>还没有人递话过来。做两班活，或者自己写一句想追查的事。</p>
          ) : (
            <div className={styles.plots}>
              {done.map((p) => plotCard(p))}
              {open.map((p) => plotCard(p))}
            </div>
          )}
          <div className={styles.newPlot}>
            <input
              className={styles.input}
              value={plotText}
              onChange={(e) => setPlotText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitPlot();
              }}
              maxLength={80}
              placeholder={`想在这${tab === "arena" ? "场子里" : "铺子里"}追查或办点什么…（写一句，自开一线）`}
              aria-label="自开一条线索"
            />
            <button type="button" className={styles.submitBtn} disabled={!!busy || !plotText.trim()} data-new-plot onClick={submitPlot}>
              自开一线
            </button>
          </div>
        </section>

        <section className={styles.section} aria-label="近日动静">
          <div className={styles.secHead}>
            <h3>近日动静</h3>
            <small>{opts.life.events.length} 条</small>
          </div>
          {opts.life.events.length === 0 ? (
            <p className={styles.empty}>还没有什么动静。</p>
          ) : (
            <ul className={styles.events}>
              {opts.life.events.slice(-5).reverse().map((e, i) => (
                <li key={`${e.at}-${i}`} className={styles.event}>
                  <span className={styles.eventAt}>第 {e.round} 轮</span>
                  <p>{e.text}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </>
    );
  };

  const node = (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="市井百业">
      <div className={styles.shell} data-testid="town-life-panel">
        <header className={styles.top}>
          <div className={styles.brand}>
            <span className={styles.plaque} aria-hidden="true">{tab === "arena" ? "斗" : "业"}</span>
            <div className={styles.brandText}>
              <h2 className={styles.title}>{tab === "arena" ? "斗兽场" : "市井百业"}</h2>
              <p className={styles.subtitle}>
                {tab === "arena"
                  ? "地下 · 铁栅擂台 · 看台与盘口"
                  : "八间铺面 · 打工、开场线索与掌柜们"}
              </p>
            </div>
          </div>
          <div className={styles.meta}>
            {view ? (
              <>
                <span>第 {view.round} 轮</span>
                <span className={styles.dot}>·</span>
                <span>{formatCalendarClock(view.clock)}</span>
                <span className={styles.dot}>·</span>
                <span>钱囊 {view.wallet.amount.toLocaleString("zh-CN")} {cur}</span>
                <span className={styles.dot}>·</span>
                <span>工钱指数 ×{Number(view.wageIndex || 1).toFixed(2)}</span>
              </>
            ) : (
              <span>正在翻册子……</span>
            )}
          </div>
          <div className={styles.tabs} role="tablist" aria-label="场地">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "shops"}
              className={`${styles.tab}${tab === "shops" ? ` ${styles.tabOn}` : ""}`}
              data-tab="shops"
              disabled={!!busy}
              onClick={() => switchTab("shops")}
            >
              市井百业
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "arena"}
              className={`${styles.tab}${tab === "arena" ? ` ${styles.tabOn}` : ""}`}
              data-tab="arena"
              disabled={!!busy}
              onClick={() => switchTab("arena")}
            >
              斗兽场
            </button>
          </div>
          <button type="button" className={styles.leaveBtn} onClick={() => void leave()} disabled={!!busy} data-action="leave-town-life">
            上街 ✕
          </button>
        </header>

        <div className={styles.body}>
          {tab === "shops" ? (
            <nav className={styles.rail} aria-label="八间铺面">
              <div className={styles.railHead}>
                <span>城里八间铺面</span>
                <small>点一家走进去</small>
              </div>
              {(view?.shops || []).map((s) => {
                const life = view!.state.shops[s.id];
                const on = s.id === (shopDef?.id || shopId);
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`${styles.railBtn}${on ? ` ${styles.railBtnOn}` : ""}`}
                    aria-current={on ? "page" : undefined}
                    disabled={!!busy}
                    data-shop={s.id}
                    onClick={() => selectShop(s.id)}
                  >
                    <span className={styles.railGlyph} aria-hidden="true">{s.glyph}</span>
                    <span className={styles.railText}>
                      <b>{s.name}</b>
                      <small>{s.kind} · 口碑 {life.reputation}</small>
                    </span>
                  </button>
                );
              })}
            </nav>
          ) : (
            <nav className={styles.rail} aria-label="斗兽场分区">
              <div className={styles.railHead}>
                <span>场里六处</span>
                <small>想走动，点名字</small>
              </div>
              {(view?.arena?.zones || []).map((z) => {
                const on = arenaLife?.zone === z.id;
                return (
                  <button
                    key={z.id}
                    type="button"
                    className={`${styles.railBtn}${on ? ` ${styles.railBtnOn}` : ""}`}
                    aria-current={on ? "page" : undefined}
                    disabled={!!busy}
                    data-arena-zone={z.id}
                    onClick={() => void call({ op: "move_arena", zone: z.id })}
                  >
                    <span className={styles.railGlyph} aria-hidden="true">{z.glyph}</span>
                    <span className={styles.railText}>
                      <b>{z.name}</b>
                      <small>{z.cue}</small>
                    </span>
                  </button>
                );
              })}
            </nav>
          )}

          <main className={styles.stage} data-tab={tab}>
            {/* 开源实拍舞台（沿用 public/game/ward/ 既有素材，Pexels License · 见 CREDITS.md）；暗色遮罩在上 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className={styles.backdrop}
              src={wardImage(tab==="arena"?"arena":shopDef?.id||shopId, (view?.clock?.period??0)>=2?"night":"day")}
              alt=""
              aria-hidden="true"
            />
            <div className={styles.scrim} aria-hidden="true" />
            <div className={styles.stageScroll}>
            {err && <div className={styles.error} role="alert">{err}</div>}
            {flash && <div className={styles.flash} role="status" aria-live="polite">{flash}</div>}
            {!view ? (
              !err && <div className={styles.loading}>推门进去，铺子就在眼前。</div>
            ) : tab === "shops" && shopDef && shopLife ? (
              <>
                <div className={styles.head}>
                  <span className={styles.headGlyph} aria-hidden="true">{shopDef.glyph}</span>
                  <div>
                    <div className={styles.eyebrow}>{shopDef.kind}</div>
                    <h1 className={styles.heading}>{shopDef.name}</h1>
                    <p className={styles.keeper}>掌柜：{shopDef.keeper} · {shopDef.keeperTitle}</p>
                  </div>
                </div>
                <p className={styles.blurb}>{shopDef.blurb}</p>
                <p className={styles.motif}>「{shopDef.keepMotif}」</p>

                {!shopLife.entered && (
                  <div className={styles.bannedBox} data-banned="shop">
                    <span>
                      你此刻不在{shopDef.name}里{shopLife.bannedUntil ? `（上回闹过一场，伙计还冷着脸，${shopLife.bannedUntil.day} 日${periodLabel(shopLife.bannedUntil.period)}前不让你进门）` : ""}。
                    </span>
                    <button
                      type="button"
                      className={styles.enterAgainBtn}
                      disabled={!!busy}
                      data-enter-again
                      onClick={() => void call({ op: "enter_shop", shop: shopDef.id })}
                    >
                      再推门进去
                    </button>
                  </div>
                )}

                <div className={styles.zones} role="group" aria-label="铺内分区">
                  {shopDef.zones.map((z) => {
                    const on = shopLife.zone === z.id;
                    return (
                      <button
                        key={z.id}
                        type="button"
                        className={`${styles.zoneChip}${on ? ` ${styles.zoneChipOn}` : ""}`}
                        aria-pressed={on}
                        disabled={!!busy}
                        data-zone={z.id}
                        onClick={() => !on && void call({ op: "move_shop", shop: shopDef.id, zone: z.id })}
                      >
                        <span aria-hidden="true">{z.glyph}</span>
                        {z.name}
                      </button>
                    );
                  })}
                </div>
                {(() => {
                  const z = shopDef.zones.find((x) => x.id === shopLife.zone) || shopDef.zones[0];
                  return (
                    <div className={styles.zoneCard}>
                      <b className={styles.zoneName}>{z?.name}</b>
                      <p className={styles.zoneBlurb}>{z?.blurb}</p>
                      <div className={styles.cueRow}>
                        <div className={styles.cue}>
                          <span>此处可做</span>
                          {z?.cue}
                        </div>
                        <button
                          type="button"
                          className={styles.troubleBtn}
                          disabled={!!busy || !shopLife.entered}
                          data-trouble
                          title="大闹一场会被当场轰出去、进冷脸期，口碑与声望一起掉"
                          onClick={trouble}
                        >
                          掀摊闹一场
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {sections({
                  buildingName: shopDef.name,
                  stat: shopLife.reputation,
                  jobs: shopDef.jobs,
                  life: shopLife,
                })}
              </>
            ) : arenaLife && view.arena ? (
              <>
                <div className={styles.head}>
                  <span className={styles.headGlyph} aria-hidden="true">斗</span>
                  <div>
                    <div className={styles.eyebrow}>地下 · 铁栅擂台</div>
                    <h1 className={styles.heading}>{view.arena.name}</h1>
                    <p className={styles.keeper}>场主：{view.arena.keeper} · {view.arena.keeperTitle}</p>
                  </div>
                </div>
                <p className={styles.blurb}>{view.arena.blurb}</p>

                {!arenaLife.entered && (
                  <div className={styles.bannedBox} data-banned="arena">
                    <span>
                      你此刻不在斗兽场里{arenaLife.bannedUntil ? `（上回闹过一场，${view.arena.keeper}还没消气，${arenaLife.bannedUntil.day} 日${periodLabel(arenaLife.bannedUntil.period)}前不让进门）` : ""}。
                    </span>
                    <button
                      type="button"
                      className={styles.enterAgainBtn}
                      disabled={!!busy}
                      data-enter-again
                      onClick={() => void call({ op: "enter_arena" })}
                    >
                      再掀帘进去
                    </button>
                  </div>
                )}

                {(() => {
                  const z = view.arena.zones.find((x) => x.id === arenaLife.zone) || view.arena.zones[0];
                  return z ? (
                    <div className={styles.zoneCard}>
                      <b className={styles.zoneName}>{z.name}</b>
                      <p className={styles.zoneBlurb}>{z.blurb}</p>
                      <div className={styles.cueRow}>
                        <div className={styles.cue}>
                          <span>此处可做</span>
                          {z.cue}
                        </div>
                        <button
                          type="button"
                          className={styles.troubleBtn}
                          disabled={!!busy || !arenaLife.entered}
                          data-trouble
                          title="大闹一场会被当场轰出去、进冷脸期，热度与声望一起掉"
                          onClick={trouble}
                        >
                          掀摊闹一场
                        </button>
                      </div>
                    </div>
                  ) : null;
                })()}

                {sections({
                  buildingName: "斗兽场",
                  stat: arenaLife.heat,
                  jobs: view.arenaJobs,
                  life: arenaLife,
                  cardNode: (
                    <section className={styles.section} aria-label="今日赛程">
                      <div className={styles.secHead}>
                        <h3>今日赛程</h3>
                        <small>榜墙贴出来的场次 · 夜里定输赢</small>
                      </div>
                      {arenaLife.cards.filter((c) => c.day === view.clock.day).length === 0 ? (
                        <p className={styles.empty}>今日榜墙还没贴出赛程——天亮后自有新的一场。</p>
                      ) : (
                        <div className={styles.cards}>
                          {arenaLife.cards
                            .filter((c) => c.day === view.clock.day)
                            .map((c: ArenaCard) => (
                              <div key={c.id} className={styles.matchCard} data-card={c.id}>
                                <span className={styles.cardPeriod}>{periodLabel(c.period)}</span>
                                <span className={styles.cardPair}>
                                  <b>{c.left}</b> 对 <b>{c.right}</b>
                                </span>
                                <span className={styles.cardStake}>彩头 {c.stake} {cur}</span>
                                <span className={styles.cardNote}>{c.winner ? `${c.winner} 胜` : c.note || "候场"}</span>
                              </div>
                            ))}
                        </div>
                      )}
                    </section>
                  ),
                })}
              </>
            ) : (
              <div className={styles.loading}>正在翻册子……</div>
            )}
            </div>
            <div className={styles.draftBar} data-draft-bar>
              <span className={styles.draftLabel}>随地推演</span>
              <input
                className={styles.input}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") sendDraft();
                }}
                maxLength={160}
                placeholder="写一句要做的、要问的…（带回下方正文，由推演来接）"
                aria-label="带回推演的一句话"
              />
              <button type="button" className={styles.submitBtn} disabled={!draftText.trim() || !onDraft} data-send-draft onClick={sendDraft}>
                带回推演
              </button>
            </div>
          </main>

          <aside className={styles.aside} aria-label="百业账">
            {view && tab === "shops" && shopDef && shopLife && (
              <>
                <section className={styles.card}>
                  <h3>掌柜与铺面</h3>
                  <ul className={styles.staffList}>
                    <li>
                      <span>{shopDef.keeper}</span>
                      <small>{shopDef.keeperTitle}</small>
                    </li>
                  </ul>
                  <p className={styles.note}>掌柜是真角色卡；买卖与盘铺仍走原铺面，这里只记你打过工、听过的话头。</p>
                </section>
                <section className={styles.card}>
                  <h3>铺子账</h3>
                  <dl className={styles.kv}>
                    <div><dt>口碑</dt><dd>{shopLife.reputation}</dd></div>
                    <div><dt>人气</dt><dd>{shopLife.bustle}</dd></div>
                    <div><dt>累计打工</dt><dd>{shopLife.jobsDone} 班</dd></div>
                    <div><dt>开场线索</dt><dd>{shopLife.plots.filter((p) => p.status === "open").length} 条</dd></div>
                  </dl>
                </section>
                <section className={styles.card}>
                  <h3>铺子流水</h3>
                  {shopLife.ledger.length === 0 ? (
                    <p className={styles.empty}>还没进过账。</p>
                  ) : (
                    <ul className={styles.ledgerList}>
                      {shopLife.ledger.slice(-5).reverse().map((l, i) => (
                        <li key={`${l.at}-${i}`} className={styles.ledgerRow}>
                          <span>{ENTRY_LABEL[l.kind] || "账"}</span>
                          <b>+{l.amount}</b>
                          <small>{l.note}</small>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
            {view && tab === "arena" && arenaLife && (
              <>
                <section className={styles.card}>
                  <h3>场子里的人</h3>
                  <ul className={styles.staffList}>
                    {(view.arena?.staff || []).map((s) => (
                      <li key={s.name}>
                        <span>{s.name}</span>
                        <small>{s.role}</small>
                      </li>
                    ))}
                  </ul>
                  <p className={styles.note}>场主、账房、医棚与教头都是真角色卡；上台比斗仍走原擂台。</p>
                </section>
                <section className={styles.card}>
                  <h3>场子账</h3>
                  <dl className={styles.kv}>
                    <div><dt>热度</dt><dd>{arenaLife.heat}</dd></div>
                    <div><dt>累计打工</dt><dd>{arenaLife.jobsDone} 班</dd></div>
                    <div><dt>开场线索</dt><dd>{arenaLife.plots.filter((p) => p.status === "open").length} 条</dd></div>
                    <div><dt>今日场次</dt><dd>{arenaLife.cards.filter((c) => c.day === view.clock.day).length} 场</dd></div>
                  </dl>
                </section>
                <section className={styles.card}>
                  <h3>榜墙</h3>
                  <ul className={styles.rankList}>
                    {[...arenaLife.circuit]
                      .sort((a, b) => b.points - a.points)
                      .slice(0, 6)
                      .map((f, i) => (
                        <li key={f.name} className={styles.rankRow}>
                          <span className={styles.rankNo}>{i + 1}</span>
                          <span className={styles.rankName}>{f.name}</span>
                          <b>{f.points}</b>
                          <small>{f.wins}胜{f.losses}负</small>
                        </li>
                      ))}
                  </ul>
                </section>
                <section className={styles.card}>
                  <h3>场子流水</h3>
                  {arenaLife.ledger.length === 0 ? (
                    <p className={styles.empty}>还没进过账。</p>
                  ) : (
                    <ul className={styles.ledgerList}>
                      {arenaLife.ledger.slice(-5).reverse().map((l, i) => (
                        <li key={`${l.at}-${i}`} className={styles.ledgerRow}>
                          <span>{ENTRY_LABEL[l.kind] || "账"}</span>
                          <b>+{l.amount}</b>
                          <small>{l.note}</small>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
          </aside>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(node, document.body) : node;
}
