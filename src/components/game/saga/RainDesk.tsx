"use client";
import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import css from "./RainDesk.module.css";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { costs, minEnergy, services } from "@/core/game/rain-service";
const Chamber = lazy(() => import("./RainChamber"));
type Row = Record<string, any>;
type Page = "house" | "intel" | "hatred";
const labels = { house: "听雨楼", intel: "情报簿", hatred: "恩怨簿" };
const endpoint = "/api/game/world/rain";
const axes = { affection: "好感", hatred: "仇恨", trust: "信任", desire: "情动", fear: "畏惧" };
function Meters({ p }: { p: Row }) {
  return (
    <div className={css.meters}>
      {Object.entries(axes).map(([key, title]) => (
        <div key={key}>
          {title}
          <span>
            <i
              style={{
                width: Math.abs(p[key]) + "%",
                background: key === "hatred" || p[key] < 0 ? "#d45f52" : "#c9a05d",
              }}
            />
          </span>
          {p[key]}
        </div>
      ))}
    </div>
  );
}
export function RainDesk({
  sessionId,
  house = false,
  focus,
  onExit,
  onSync,
}: {
  sessionId?: string | null;
  house?: boolean;
  focus?: string;
  onExit?: () => void;
  onSync?: (v: Row) => void;
}) {
  const [proposal, propose] = useState("");
  const [page, setPage] = useState<Page | null>(null),
    [v, set] = useState<Row>(),
    [message, say] = useState(""),
    [busy, wait] = useState(false);
  const [name, choose] = useState(focus || ""),
    [text, write] = useState(""),
    [place, locate] = useState(""),
    [party, invite] = useState<string[]>([]);
  const dialog = useRef<HTMLDialogElement>(null),
    active = useRef(false);
  const person = v?.people.find((p: Row) => p.name === name),
    seat = v?.seat;
  const open = (next: Page | null) => {
    if (active.current) return;
    write("");
    say("");
    setPage(next);
  };
  async function run(op = "", opts: Row = {}) {
    if (active.current || !sessionId) return;
    active.current = true;
    wait(true);
    say("");
    try {
      const query = "?sessionId=" + encodeURIComponent(sessionId);
      if (!op && house) {
        const res = await fetch("/api/game/world/brothel" + query, { cache: "no-store" });
        if (!res.ok) throw Error("无法读取楼中名册");
      }
      const res = await fetch(
        endpoint + (op ? "" : query),
        op
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sessionId, op, rev: v?.rev, name, text, place, party, ...opts }),
            }
          : { cache: "no-store" },
      );
      const j = await res.json();
      if (!res.ok) throw Error(j.error || "未能读取");
      set(j);
      if (!j.seat || op === "invite") propose("");
      say(j.message);
      if (op) {
        write("");
        locate("");
        onSync?.(j);
        notifyLedgerChanged("rain");
      }
      if (op === "depart" && house) {
        setPage(null);
        onExit?.();
      }
    } catch (err) {
      say(err instanceof Error ? err.message : "未能读取，请刷新核对");
    } finally {
      active.current = false;
      wait(false);
    }
  }
  useEffect(() => {
    if (focus || page) void run();
  }, [!!page, sessionId, focus]);
  useEffect(() => {
    if (page && !dialog.current?.open) dialog.current?.showModal();
  }, [page]);
  if (!sessionId) return null;
  const button = (op: string, label: string, params: Row = {}, disabled = false) => (
    <button type="button" disabled={busy || disabled} onClick={() => void run(op, params)}>
      {label}
    </button>
  );
  const card = (name: string, label: string) => (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        dialog.current?.close();
        open(null);
        requestCharacterCard(name);
      }}
    >
      {label} · {name}
    </button>
  );
  const picker = (
    <select value={name} onChange={(e) => choose(e.target.value)} aria-label="当事人">
      <option value="">选择当事人</option>
      {v?.people.map((x: Row) => (
        <option key={x.name}>{x.name}</option>
      ))}
    </select>
  );
  const input = (action: string, tip: string) => (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run(action);
      }}
    >
      <input
        maxLength={300}
        value={text}
        onChange={(e) => write(e.target.value)}
        placeholder={tip}
        aria-label={tip}
      />
      <button
        type="submit"
        disabled={busy || !text.trim() || (action === "talk" && seat?.host && v?.actor.stamina < costs.talk)}
      >
        {action === "talk" ? (seat?.host ? "接话 −2" : "说给对方听") : action === "note" ? "记下" : "求和"}
      </button>
    </form>
  );
  const people = v?.people || [];
  return (
    <>
      <div className={css.entry}>
        {house ? (
          <button type="button" onClick={() => open("house")}>
            花名册 · 挂牌
          </button>
        ) : focus ? (
          <button
            type="button"
            onClick={() => {
              choose(focus);
              open("hatred");
            }}
          >
            查看恩怨 {person && " · 好感 " + person.affection + " ／ 仇恨 " + person.hatred}
          </button>
        ) : (
          <>
            {(["intel", "hatred"] as Page[]).map((k) => (
              <button type="button" key={k} onClick={() => open(k)}>
                {labels[k]}
              </button>
            ))}
          </>
        )}
      </div>
      {page &&
        createPortal(
          <dialog
            ref={dialog}
            className={css.panel}
            aria-label={labels[page]}
            onCancel={(e) => {
              e.preventDefault();
              open(null);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <header>
              <div>
                {(house ? (["house", "intel", "hatred"] as Page[]) : (["intel", "hatred"] as Page[])).map((k) => (
                  <button key={k} aria-pressed={k === page} onClick={() => open(k)}>
                    {labels[k]}
                  </button>
                ))}
              </div>
              <div>
                {button("", "刷新")}
                <button onClick={() => open(null)} disabled={busy}>
                  收起
                </button>
              </div>
            </header>
            <div className={css.status} role="status">
              <span>
                {busy ? "正在处理…" : message || "第 " + (v?.clock.day || 1) + " 天 · " + (v?.here || "城中")}
              </span>
              <b>{v?.balance} 文</b>
            </div>
            {v && (
              <section key={page}>
                {page === "house" && !seat && (
                  <>
                    <div className={css.vitals}>
                      {card(v.actor.name, "本人角色卡")}
                      <b>体力 {v.actor.stamina}/100</b>
                      {button("rest", "歇一时段 +40", {}, v.actor.stamina >= 100)}
                    </div>
                    {v.receipt && (
                      <article className={css.bill}>
                        <h3>
                          上席 · {v.receipt.name}　实收 {v.receipt.income} 文
                        </h3>
                        <div>
                          席钱 {v.receipt.fee} ＋ 赏钱 {v.receipt.tip} − 楼里抽成{" "}
                          {v.receipt.gross - v.receipt.income} 文
                        </div>
                        <small>
                          第 {v.receipt.day} 日　{v.receipt.turns} 轮 · 满意 {v.receipt.score} · 体力 −
                          {v.receipt.spent}
                        </small>
                      </article>
                    )}
                    <h2>今晚听谁的曲</h2>
                    <div className={css.grid}>
                      {v.performers.map((x: Row) => (
                        <article key={x.name}>
                          <h3>{x.name}</h3>
                          <p>{x.name === "白蘅" ? "花魁 · 只应琴席" : "雅间 · 可另行私邀"}</p>
                          {button("book", "点席 " + x.price + " 文", { name: x.name }, v.balance < x.price)}
                        </article>
                      ))}
                    </div>
                    <p>点席费只付本席。白蘅看重见闻、好感与信任，私邀须得本人应允。</p>
                    <h2>我的花牌</h2>
                    <article>
                      <h3>
                        {v.member ? v.rank : "尚未入楼"}　·　魅力 {v.charm}
                      </h3>
                      <p>魅力与名次越高，越可能遇到富客、强者或有特殊偏好的来客。楼里取七成，你得三成。</p>
                      {v.member ? (
                        <>
                          <p>
                            花榜分 {v.xp}
                            {v.next ? " / " + v.next : ""}　已接 {v.served} 席　累计实收 {v.earnings} 文
                          </p>
                          <p>开席消耗 4 点体力，接话每次 2 点。回应客人的来意，至少互动三轮才可收席。</p>
                          {button("host", "挂牌迎客 −4", {}, v.actor.stamina < minEnergy)}
                          {v.actor.stamina < minEnergy && <small>最低需 {minEnergy} 点体力，先歇一会儿。</small>}
                          {button("art", v.art ? "只卖艺 · 改为可私邀" : "可私邀 · 改为只卖艺")}
                          {button("redeem", "赎身 " + v.redeem + " 文", {}, v.balance < v.redeem)}
                        </>
                      ) : (
                        button("join", "向九娘投帖 · 自愿签活契")
                      )}
                      {v.patrons.map((x: Row) => (
                        <div key={x.name}>
                          {x.name} · 第 {x.due} 日{" "}
                          {button("patron", "领供养", { name: x.name }, x.due > v.clock.day)}
                        </div>
                      ))}
                    </article>
                    <h2>花榜</h2>
                    {v.board.map((x: Row, i: number) => (
                      <p key={x.name}>
                        {i + 1}　{x.name}　 ·　{x.score} 分
                      </p>
                    ))}
                    <details>
                      <summary>最近五笔楼账</summary>
                      {v.ledger.map((x: Row, i: number) => (
                        <p key={i}>
                          {x.note} · 总价 {x.amount} 文
                        </p>
                      ))}
                    </details>
                  </>
                )}
                {page === "house" && seat && (
                  <div className={css.seats}>
                    <div>
                      <div className={css.vitals}>
                        {card(seat.name, seat.host ? "客人卡" : "人物卡")}
                        {card(v.actor.name, "本人卡")}
                      </div>
                      <h2>
                        {seat.name}{" "}
                        <small>
                          　{seat.role} · {seat.gender === "male" ? "男" : "女"} {seat.age && seat.age + " 岁"}
                        </small>
                      </h2>
                      <p>
                        {seat.realm}　{seat.personality}
                      </p>
                      <details>
                        <summary>外貌与来历</summary>
                        <p>{seat.appearance}</p>
                        <p>{seat.background}</p>
                      </details>
                      {seat.host && (
                        <small>
                          {seat.visits ? "回头客 · 第 " + (seat.visits + 1) + " 次赴席" : "初来听雨楼"}
                        </small>
                      )}
                      {seat.host && (
                        <article>
                          来意　{seat.request}
                          {seat.nextWant && <p>眼下想要　{seat.nextWant}</p>}
                          <p>喜好　{seat.preference}</p>预算　{seat.budget} 文
                        </article>
                      )}
                      <h3>
                        满意 {seat.score} / 100　<small>{seat.host && seat.progress.stage}</small>
                      </h3>
                      <progress max="100" value={seat.score} />
                      {seat.host && (
                        <div className={css.bill}>
                          <strong>预计实收 {seat.pay.income} 文</strong>　席钱 {seat.pay.fee} ＋ 赏钱{" "}
                          {seat.pay.tip} 文<p>满意达到 45 开始有赏钱，你留三成。{seat.progress.hint}</p>
                        </div>
                      )}
                      {seat.name === "白蘅" && (
                        <p>
                          谈资 {v.topics}/8　信任 {seat.axes.trust}/35　好感 {seat.axes.affection}/55
                        </p>
                      )}
                      {seat.agreed ? (
                        <>
                          <Suspense fallback={<p>正在布置厢房…</p>}>
                            <Chamber seat={seat} />
                          </Suspense>
                          <div className={css.moves}>
                            {v.moves.map((x: Row) => (
                              <span key={x.id}>
                                {button(
                                  "move",
                                  (seat.requested === x.id ? "对方想选 · " : "") + x.label + " −" + x.cost,
                                  { id: x.id },
                                  x.cost > v.actor.stamina,
                                )}
                              </span>
                            ))}
                          </div>
                          {button("stop", "停下 · 回到交谈")}
                        </>
                      ) : seat.host && seat.refused ? (
                        <p>对方已经叫停，本席回到交谈和才艺。</p>
                      ) : (
                        <div className={css.invite}>
                          <h3>厢房 · 亲密项目</h3>
                          {seat.host && button("boundary", seat.art ? "本席只卖艺 · 改为可私邀" : "改回只卖艺")}
                          <select
                            aria-label="选择亲密项目"
                            value={proposal}
                            onChange={(e) => propose(e.target.value)}
                          >
                            <option value="">先问对方的意愿</option>
                            {v.choices.map((x: Row) => (
                              <option key={x.id} value={x.id}>
                                {x.label} · 体力 −{x.cost}
                              </option>
                            ))}
                          </select>
                          {seat.host && !seat.progress.turns && <small>先接一句话，认识对方再私邀。</small>}
                          {button(
                            "invite",
                            seat.host ? "提出私邀 −2" : "询问是否愿意同赴厢房",
                            { id: proposal },
                            !!(seat.host && (seat.art || !seat.progress.turns || v.actor.stamina < costs.invite)),
                          )}
                        </div>
                      )}
                    </div>
                    <div>
                      <div className={css.vitals}>
                        <strong>
                          {v.actor.name} · 体力 {v.actor.stamina}/100
                        </strong>
                        {seat.host && (
                          <small>
                            有效互动 {seat.progress.turns}/3 ·{" "}
                            {seat.progress.ready
                              ? "可领钱"
                              : seat.progress.responded
                                ? "已回应来意"
                                : "待回应来意"}
                          </small>
                        )}
                      </div>
                      <h2>{seat.agreed ? "帘内私语" : "席间交谈"}</h2>
                      {seat.opening && (
                        <blockquote className={css.guest}>
                          {seat.name}　「{seat.opening}」
                        </blockquote>
                      )}
                      <article className={css.lines}>
                        {seat.lines.length === 0 && <p>问问对方为何而来，或选一条见闻作谈资。</p>}
                        {seat.lines
                          .slice()
                          .reverse()
                          .map((x: Row, i: number) => (
                            <div key={i}>
                              <b>你　{x.text}</b>
                              <p>
                                {seat.name}　{x.reply}
                              </p>
                              <small>
                                {x.reason}　{x.cost > 0 && "体力 −" + x.cost + " · "}满意度{" "}
                                {x.change >= 0 ? "+" : ""}
                                {x.change}
                              </small>
                            </div>
                          ))}
                      </article>
                      {seat.host && (
                        <div className={css.actions}>
                          {services.map((a) => (
                            <span key={a.id}>
                              {button(
                                "attend",
                                a.label + " −" + a.cost,
                                { id: a.id },
                                v.actor.stamina < a.cost || (!seat.progress.turns && a.id === "answer"),
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                      {input("talk", "接对方的话，试着哄一哄或自拟动作")}
                      <select value="" aria-label="选择谈资" onChange={(e) => write(e.target.value)}>
                        <option value="">从情报簿挑一条谈资</option>
                        {v.book.map((x: Row) => (
                          <option key={x.id} value={x.claim}>
                            {x.claim}
                          </option>
                        ))}
                      </select>
                      <p>
                        {seat.host
                          ? "收起会保留当前进度。收席耗一时段，体力需另行休息恢复。"
                          : "散席消耗一个时段，已付点席费不退。"}
                      </p>
                      {button(
                        "finish",
                        seat.host ? "收席领钱" : "结账休息",
                        {},
                        seat.host ? !seat.progress.ready : !seat.lines.length,
                      )}
                      {button("cancel", seat.host ? "提前散席 · 无收入" : "提前散席")}
                    </div>
                  </div>
                )}
                {page === "intel" && (
                  <>
                    <h2>新记一条风声</h2>
                    {picker}
                    <input
                      placeholder="原话中的地点（可空）"
                      value={place}
                      onChange={(e) => locate(e.target.value)}
                    />
                    {input("note", "写下听闻或亲历的秘密")}
                    <p>自述需先核实。已交易的消息不能再卖。同行可选，留空独行。</p>
                    {v.party.map((n: string) => (
                      <label key={n}>
                        <input
                          type="checkbox"
                          checked={party.includes(n)}
                          onChange={(e) => invite(e.target.checked ? [...party, n] : party.filter((x) => x !== n))}
                        />
                        {n}
                      </label>
                    ))}
                    {v.book.length === 0 && <p>暂无消息。与人物交谈，带有秘密或行踪的消息会记在这里。</p>}
                    {v.book.map((x: Row) => (
                      <article key={x.id}>
                        <h3>{x.claim}</h3>
                        <p>
                          {x.source}　·　{x.about}　
                          {(x.shared?.length || 0) > 0 && "已另传 " + x.shared.length + " 人"}　
                          {
                            ({ unverified: "待查", confirmed: "属实", false: "不实", trap: "圈套" } as Row)[
                              x.verdict
                            ]
                          }
                          　{x.used}
                        </p>
                        {x.verdict === "unverified" &&
                          (x.destination ? (
                            <>
                              {button("depart", "前往" + x.destination, { id: x.id })}
                              {button(
                                "search",
                                "到场寻找",
                                { id: x.id },
                                x.trip?.destination !== v.here || !x.trip,
                              )}
                            </>
                          ) : (
                            button("verify", "找知情人查证", { id: x.id })
                          ))}
                        {!x.used && !["false", "trap"].includes(x.verdict) && (
                          <>
                            {button(
                              "sell",
                              "出售 " + x.value * (x.verdict === "confirmed" ? 3 : 1) + " 文",
                              { id: x.id },
                              x.source === "自述" && x.verdict !== "confirmed",
                            )}
                            {button("exchange", "交换消息", { id: x.id })}
                            {x.about && button("leverage", "冒险向" + x.about + "交涉", { id: x.id })}
                          </>
                        )}
                        {!!x.income &&
                          button(
                            "collect",
                            "第 " + x.due + " 日收 " + x.income + " 文",
                            { id: x.id },
                            v.clock.day < x.due,
                          )}
                      </article>
                    ))}
                  </>
                )}
                {page === "hatred" && (
                  <>
                    <h2>人情与旧怨</h2>
                    {picker}
                    <p>好感与仇恨各自增减。主动求和要花一个时段，对方也可能拒绝。</p>
                    {[...people]
                      .sort((a, b) => b.hatred - a.hatred)
                      .filter((x) => !name || x.name === name)
                      .map((x) => (
                        <article key={x.name}>
                          <h3>
                            {x.name}　
                            <small>
                              {x.hatred >= 70
                                ? "伺机报复"
                                : x.hatred >= 35
                                  ? "积怨难消"
                                  : x.hatred
                                    ? "心有芥蒂"
                                    : "暂无旧怨"}
                            </small>
                          </h3>
                          <Meters p={x} />
                          {x.reasons?.map((h: Row, i: number) => (
                            <p key={i}>
                              第 {h.round} 轮 · {h.reason}　仇恨 {h.delta > 0 ? "+" : ""}
                              {h.delta}
                            </p>
                          ))}
                          {x.history.map((h: Row, i: number) => (
                            <p key={i}>
                              {h.text}　
                              {Object.entries(h.deltas || {})
                                .map(([k, d]) => (axes as Row)[k] + " " + (Number(d) > 0 ? "+" : "") + d)
                                .join("　")}
                            </p>
                          ))}
                          {!!x.hatred &&
                            x.alive &&
                            (name === x.name ? (
                              input("reconcile", "你打算怎么和解？")
                            ) : (
                              <button onClick={() => choose(x.name)}>单独交涉</button>
                            ))}
                        </article>
                      ))}
                  </>
                )}
              </section>
            )}
          </dialog>,
          document.body,
        )}
    </>
  );
}
