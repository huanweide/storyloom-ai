"use client";
import { formatCalendarDay } from "@/core/game/world-clock";
import {ageMark} from "./role-age";
import { gameAudio } from "./game-audio";
import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import css from "./RainDesk.module.css";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { costs, minEnergy } from "@/core/game/rain-service";
import { REST_ACTIVITIES, type RestActivityId } from "@/core/game/rest-activities";
import { RainTableActions } from "./RainTableActions";
import { TidingsDesk } from "./TidingsDesk";
type Row = Record<string, any>;
export type RainSection = "book" | "work" | "ledger" | "rest" | "intel" | "hatred";
type Page = "house" | "intel" | "hatred";
const labels = { house: "青楼", intel: "情报簿", hatred: "恩怨簿" };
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
  initialSection,
  focus,
  onExit,
  onSync,
}: {
  sessionId?: string | null;
  house?: boolean;
  initialSection?: RainSection;
  focus?: string;
  onExit?: () => void;
  onSync?: (v: Row) => void;
}) {
  const [terms, offer] = useState("standard");

  const [section, changeSection] = useState<RainSection>(
    initialSection === "intel" || initialSection === "hatred" ? "book" : initialSection || "book",
  );
  const [solo, showSolo] = useState(initialSection === "book" && !!focus);
  const [page, setPage] = useState<Page | null>(
      initialSection === "intel" || initialSection === "hatred"
        ? initialSection
        : initialSection
          ? "house"
          : null,
    ),
    [v, set] = useState<Row>(),
    [message, say] = useState(""),
    [busy, wait] = useState(false);
  const [name, choose] = useState(focus || ""),
    [text, write] = useState(""),
    [place, locate] = useState(""),
    [party, invite] = useState<string[]>([]);
  const [restPartner, setRestPartner] = useState("");
  const [restChoiceMap, setRestChoiceMap] = useState<Record<string, string>>({});
  const [intelFilter, setIntelFilter] = useState<"all" | "public" | "rumor" | "inner" | "secret">("all");
  const dialog = useRef<HTMLDialogElement>(null),
    active = useRef(false);
  const unit = v?.currency || "文";
  const person = v?.people.find((p: Row) => p.name === name),
    seat = v?.seat;
  const open = (next: Page | null) => {
    if (active.current) return;
    write("");
    say("");
    setPage(next);
    if (!next && initialSection) onExit?.();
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
      // 新客入档可能伴随城镇补卡。先核对同一席和体力，不自动重放写操作。
      let rev = v?.rev;
      if (op && seat) {
        const check = await fetch(endpoint + query, { cache: "no-store" });
        if (!check.ok) throw Error("无法核对席面");
        const latest = await check.json();
        if (latest.rev !== rev) {
          const snapshot = (x: Row) => JSON.stringify([x.actor, x.clock, x.seat, x.share, x.balance, x.topics]);
          if (!v || snapshot(v) !== snapshot(latest)) {
            set(latest);
            throw Error("席面已变，请核对后再行动。");
          }
          rev = latest.rev;
        }
      }
      const res = await fetch(
        endpoint + (op ? "" : query),
        op
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sessionId, op, rev,
                name: seat && ["talk", "cancel", "finish", "move", "stop", "cadence", "tender"].includes(op)
                  ? seat.name : name, text, place, party, ...opts }),
            }
          : { cache: "no-store" },
      );
      const j = await res.json();
      if (res.status === 409) {
        const fresh = await fetch(endpoint + query, { cache: "no-store" });
        if (fresh.ok) set(await fresh.json());
        throw Error("席面有变，已重新核对。请看清再继续。");
      }
      if (!res.ok) throw Error(j.error || "未能读取");
      set(j);
      if (op === "parlor" && opts.id === "show" && j.seat?.program === "琴")
        gameAudio.playRain(j.seat.name === "白蘅" ? "curtain" : "window");
      if ((op === "perform" && opts.id === "qin") || (op === "attend" && opts.id === "music"))
        gameAudio.playRain("window");
      if (op === "finish" && seat?.host && j.receipt) changeSection("ledger");

      say(j.message);
      if (!op && page === "intel") onSync?.(j);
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
  const button = (op: string, label: string, params: Row = {}, disabled = false, cls = "") => (
    <button
      type="button"
      className={cls || undefined}
      disabled={busy || disabled}
      onClick={() => void run(op, params)}
    >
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
  const oldBook = (v?.book || []).filter((row: Row) => !row.thread);
  return (
    <>
      {!initialSection && (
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
      )}
      {page &&
        createPortal(
          <dialog
            ref={dialog}
            className={css.panel}
            data-table={page === "house" && !!seat ? "open" : undefined}
            aria-label={labels[page]}
            onCancel={(e) => {
              e.preventDefault();
              open(null);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <header>
              <div>
                {initialSection ? (
                  <h2>
                    {page === "house"
                      ? seat
                        ? seat.agreed
                          ? "厢房私席"
                          : seat.host
                            ? "今日待客"
                            : "勾栏听曲"
                        : section === "work"
                          ? v?.member
                            ? "我的花牌"
                            : "投帖问契"
                          : section === "ledger"
                            ? "本席账单"
                            : "点席"
                      : labels[page]}
                  </h2>
                ) : (
                  (house ? (["house", "intel", "hatred"] as Page[]) : (["intel", "hatred"] as Page[])).map(
                    (k) => (
                      <button key={k} aria-pressed={k === page} onClick={() => open(k)}>
                        {labels[k]}
                      </button>
                    ),
                  )
                )}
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
                {busy ? "正在处理…" : message || formatCalendarDay(v?.clock.day || 1) + " · " + (v?.here || "城中")}
              </span>
              <b className={css.balance}>
                {v?.balance} {unit}
              </b>
            </div>
            {v && (
              <section key={page + (seat ? "-seat" : section)}>
                {page === "house" && !seat && (
                  <>
                    <div className={css.vitals}>
                      {card(v.actor.name, "本人角色卡")}
                      <b>体力 {v.actor.stamina}/100</b>
                      {(!initialSection || section === "rest" || section === "ledger") &&
                        button(
                          "rest",
                          "歇一时段 +" + Math.min(40, 100 - v.actor.stamina),
                          {},
                          v.actor.stamina >= 100,
                        )}
                    </div>
                    {!initialSection && (
                      <nav aria-label="楼内事务">
                        {(
                          [
                            ["book", "点席"],
                            ["work", v.member ? "我的花牌" : "投帖问契"],
                            ["ledger", "花榜与账簿"],
                            ["rest", "歇息"],
                          ] as const
                        ).map(([id, title]) => (
                          <button
                            key={id}
                            disabled={busy}
                            aria-pressed={section === id}
                            onClick={() => {
                              changeSection(id);
                              showSolo(false);
                            }}
                          >
                            {title}
                          </button>
                        ))}
                      </nav>
                    )}
                    {section === "rest" && (
                      <article className={css.restStage} data-testid="rain-fun-rest">
                        <div className={css.restHead}>
                          <h3>榻畔温存 · 趣味歇息</h3>
                          <p>
                            不再只有干巴巴的「体力+40」：挑一位共憩伴侣或独处听雨，做一次小抉择——可套出情报风声、洗净红痕、清不应期或涨琴艺经验。
                            {v.actor.stamina >= 100 ? "（此刻体力已满，仍可体验互动剧情与线索。）" : ""}
                          </p>
                        </div>
                        <div className={css.restToolbar}>
                          <label className={css.restPartnerLabel}>
                            <span>共憩伴侣</span>
                            <select
                              value={restPartner}
                              onChange={(e) => setRestPartner(e.target.value)}
                              aria-label="共憩伴侣"
                            >
                              <option value="">独处（无需伴侣）</option>
                              {people.filter((x: Row) => x.alive).map((x: Row) => (
                                <option key={x.name} value={x.name}>
                                  {x.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <div className={css.restGrid}>
                          {REST_ACTIVITIES.map((act) => {
                            const selectedChoice = restChoiceMap[act.id] || act.choices[0].id;
                            const missingPartner = act.needsPartner && !restPartner;
                            return (
                              <article key={act.id} className={css.restCard} data-rest-activity={act.id}>
                                <div className={css.restCardTitle}>
                                  <i aria-hidden="true">{act.glyph}</i>
                                  <h4>{act.label}</h4>
                                </div>
                                <p className={css.restCardDesc}>{act.tagline}</p>
                                <div className={css.restTagRow}>
                                  {act.rewardTags.map((tag) => (
                                    <span key={tag}>{tag}</span>
                                  ))}
                                </div>
                                <div className={css.restChoices}>
                                  {act.choices.map((ch) => (
                                    <button
                                      key={ch.id}
                                      type="button"
                                      disabled={busy}
                                      aria-pressed={selectedChoice === ch.id}
                                      title={ch.hint}
                                      onClick={() =>
                                        setRestChoiceMap((prev) => ({ ...prev, [act.id]: ch.id }))
                                      }
                                    >
                                      {ch.label}
                                    </button>
                                  ))}
                                </div>
                                {button(
                                  "rest_activity",
                                  missingPartner ? "请先选择共憩伴侣" : `就这样做 · ${act.choices.find((c) => c.id === selectedChoice)?.label || ""}`,
                                  {
                                    id: act.id as RestActivityId,
                                    name: restPartner,
                                    choice: selectedChoice,
                                  },
                                  missingPartner,
                                  css.primary,
                                )}
                              </article>
                            );
                          })}
                        </div>
                        {v.lastRest && (
                          <article className={css.restEcho} data-testid="rain-last-rest">
                            <h4>
                              上一次歇息 · {v.lastRest.label}（{v.lastRest.choiceLabel}）
                            </h4>
                            <p>{v.lastRest.narrative}</p>
                            {v.lastRest.partnerReply && <blockquote>{v.lastRest.partnerReply}</blockquote>}
                            <div className={css.restTagRow}>
                              {(v.lastRest.effectBadges || []).map((b: string) => (
                                <span key={b}>{b}</span>
                              ))}
                            </div>
                          </article>
                        )}
                      </article>
                    )}
                    {section === "ledger" && v.receipt && (
                      <article className={css.bill}>
                        <h3>
                          上席 · {v.receipt.name}　实收 {v.receipt.income} {unit}
                        </h3>
                        <div>
                          席钱 {v.receipt.fee} ＋ 赏钱 {v.receipt.tip} − 楼里抽成{" "}
                          {v.receipt.gross - v.receipt.income} {unit}
                        </div>
                        <small>
                          {formatCalendarDay(v.receipt.day)}　{v.receipt.turns} 轮 · 满意 {v.receipt.score} · 体力 −
                          {v.receipt.spent}
                        </small>
                      </article>
                    )}
                    {section === "book" && (
                      <>
                        <h2>{solo ? focus + " · 邀约" : "今晚听谁的曲"}</h2>
                        <div className={css.grid}>
                          {v.performers
                            .filter((x: Row) => !solo || x.name === focus)
                            .map((x: Row) => (
                              <article key={x.name} className={css.actCard}>
                                <h3>{x.name} · {ageMark(x.age)}</h3>
                                <p className={css.actMeta}>
                                  {x.role} · 《{x.work}》 ·{" "}
                                  {x.only ? "只卖艺" : x.name === "白蘅" ? "隔帘琴席" : "可议私邀"}
                                </p>
                                {button(
                                  "book",
                                  (x.only ? "清席 · 只卖艺 " : "点席 ") + x.price + " " + unit,
                                  { name: x.name, id: x.only ? "arts" : "open" },
                                  v.balance < x.price,
                                  css.primary,
                                )}
                                {!x.only &&
                                  button(
                                    "book",
                                    "清席 · 只赏艺 " + x.price + " " + unit,
                                    { name: x.name, id: "arts" },
                                    v.balance < x.price,
                                    css.ghost,
                                  )}
                              </article>
                            ))}
                        </div>

                        {solo && <button onClick={() => showSolo(false)}>查看全部花名册</button>}
                      </>
                    )}
                    {section === "work" && (
                      <>
                        {!initialSection && <h2>我的花牌</h2>}
                        <article>
                          <h3>
                            {v.member ? v.rank : "尚未入楼"}　·　魅力 {v.charm}
                          </h3>
                          <p>
                            魅力与名次越高，越可能遇到富客、强者或有特殊偏好的来客。
                            {v.member && <>本席自留 {Math.round((v.share ?? 0.3) * 10)} 成。</>}
                          </p>
                          {v.member ? (
                            <>
                              <p>
                                花榜分 {v.xp}
                                {v.next ? " / " + v.next : ""}　已接 {v.served} 席　累计实收 {v.earnings} {unit}
                              </p>
                              <p>开席消耗 4 点体力，接话每次 2 点。交谈或献艺一次后可结账，赏钱随满意度变化。</p>
                              {button("host", "挂牌迎客 −4", {}, v.actor.stamina < minEnergy, css.primary)}
                              {v.actor.stamina < minEnergy && (
                                <small>最低需 {minEnergy} 点体力，先歇一会儿。</small>
                              )}
                              {button("art", v.art ? "只卖艺 · 改为可私邀" : "可私邀 · 改为只卖艺")}
                              {button("redeem", "赎身 " + v.redeem + " " + unit, {}, v.balance < v.redeem)}
                            </>
                          ) : (
                            <div className={css.terms}>
                              <p>九娘把两份活契推过来。初挂牌只接才艺席，随时可按契赎身。</p>
                              <button aria-pressed={terms === "standard"} onClick={() => offer("standard")}>
                                自留三成 · 赎身 300 {unit}
                              </button>
                              <button aria-pressed={terms === "share"} onClick={() => offer("share")}>
                                自留四成 · 赎身 500 {unit}
                              </button>
                              {button("join", "向九娘投帖 · 自愿签活契", { id: terms }, false, css.primary)}
                            </div>
                          )}
                          {v.patrons.map((x: Row) => (
                            <div key={x.name}>
                              {x.name} · {ageMark(x.age)} · 第 {x.due} 日{" "}
                              {button("patron", "领供养", { name: x.name }, x.due > v.clock.day)}
                            </div>
                          ))}
                        </article>
                      </>
                    )}
                    {section === "ledger" && (
                      <>
                        <h2>明账 · {v.openForBusiness ? "营业中" : "歇业"}</h2>
                        <p>楼中净收　{v.dayIncome ?? 0} {unit}　·　个人实收　{v.earnings ?? 0} {unit}</p>
                        <h2>花榜</h2>
                        {v.board.map((x: Row, i: number) => (
                          <p key={x.name}>
                            {i + 1}　{x.name} · {ageMark(x.age)} · {x.score} 分
                          </p>
                        ))}
                        <details open>
                          <summary>近期楼账</summary>
                          {v.ledger.map((x: Row, i: number) => (
                            <p key={i}>
                              {x.note}　{x.amount > 0 ? "+" : ""}{x.amount} {unit}
                            </p>
                          ))}
                        </details>
                      </>
                    )}
                  </>
                )}
                {page === "house" && seat && (
                  <div className={css.seats} data-testid="rain-seat">
                    <div className={css.stageColumn} key={seat.name + (seat.agreed ? "inside" : "outside")}>
                      <RainTableActions v={v} busy={busy} button={button} />
                    </div>
                    <aside className={css.guestCard} aria-label="席间人物">
                      {card(seat.name, seat.host ? "客人卡" : "人物卡")}
                      <h2>
                        {seat.name}{" "}
                        <small>
                          　{seat.role} · {seat.gender === "male" ? "男" : "女"} · {ageMark(seat.age)}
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
                          {seat.visits ? "回头客 · 第 " + (seat.visits + 1) + " 次赴席" : "初来青楼"}
                        </small>
                      )}
                      {seat.host && (
                        <article>
                          来意　{seat.request}
                          {seat.nextWant && <p>眼下想要　{seat.nextWant}</p>}
                          <p>喜好　{seat.preference}</p>预算　{seat.budget} {unit}
                        </article>
                      )}
                      <h3>
                        满意 {seat.score} / 100{seat.agreed && <>　·　亲密 {seat.closeness}</>}　
                        <small>{seat.host && seat.progress.stage}</small>
                      </h3>
                      <progress max="100" value={seat.score} />
                      {seat.host && (
                        <div className={css.bill}>
                          <strong>
                            预计实收 {seat.pay.income} {unit}
                          </strong>
                          　席钱 {seat.pay.fee} ＋ 赏钱 {seat.pay.tip} {unit}
                          <p>
                            自留 {Math.round((v.share ?? 0.3) * 10)} 成。
                            {seat.progress.hint}
                          </p>
                        </div>
                      )}
                    </aside>
                    <div className={css.parley}>
                      <div className={css.vitals}>
                        <strong>
                          {card(v.actor.name, "本人卡")} · {ageMark(v.actor.age)}　体力 {v.actor.stamina}/100
                        </strong>
                        {seat.host && (
                          <small>
                            已互动 {seat.progress.turns} 次 ·{" "}
                            {seat.progress.ready ? "可结账" : "初见"}
                          </small>
                        )}
                      </div>
                      <h2>{seat.inner ? "雅间 · 内房" : seat.agreed ? "帘内私语" : "席间交谈"}</h2>
                      {!seat.inner && !seat.agreed && seat.opening && (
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
                              <b>
                                {x.kind === "move" ? "" : "你　"}
                                {x.text}
                              </b>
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
                      {input("talk", "接对方的话，试着哄一哄或自拟动作")}
                      <select value="" aria-label="选择谈资" onChange={(e) => write(e.target.value)}>
                        <option value="">从情报簿挑一条谈资</option>
                        {oldBook.map((x: Row) => (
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
                        seat.host ? "收席结账" : "结账休息",
                        {},
                        seat.host ? !seat.progress.ready : !seat.lines.length,
                        seat.host ? css.primary : "",
                      )}
                      {button("cancel", seat.host ? "提前散席 · 无收入" : "提前散席")}
                    </div>
                  </div>
                )}
                {page === "intel" && (
                  <>
                    <div
                      data-testid="rain-intel-circles"
                      style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}
                    >
                      {(
                        [
                          ["all", "全部"],
                          ["public", "街谈"],
                          ["rumor", "传闻"],
                          ["inner", "圈内"],
                          ["secret", "绝密"],
                        ] as const
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          aria-pressed={intelFilter === k}
                          onClick={() => setIntelFilter(k)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    {Array.isArray(v.intelFeed) && v.intelFeed.length > 0 && (
                      <div data-testid="rain-merged-intel" style={{ display: "grid", gap: 8, marginBottom: 12 }}>
                        {v.intelFeed
                          .filter((x: Row) => intelFilter === "all" || x.circle === intelFilter)
                          .map((x: Row) => (
                            <article key={x.id}>
                              <h3>
                                <span style={{ fontSize: 12, marginRight: 6, opacity: 0.78 }}>
                                  〔{x.circleLabel || "传闻"}〕
                                </span>
                                {x.claim}
                              </h3>
                              <p>
                                {x.source}
                                {x.destination ? " · " + x.destination : ""}
                              </p>
                            </article>
                          ))}
                      </div>
                    )}
                    <TidingsDesk sessionId={sessionId} mode="book" onChanged={() => {
                      notifyLedgerChanged("rain");
                      void run();
                    }} />
                    <details>
                      <summary>旧簿 · {oldBook.length} 条</summary>
                      <h2>新记一条风声</h2>
                      {picker}
                      <input
                        placeholder="原话中的地点（可空）"
                        value={place}
                        onChange={(e) => locate(e.target.value)}
                      />
                      {input("note", "写下听闻或亲历的秘密")}
                      {v.party.map((n: string) => (
                        <label key={n}>
                          <input
                            type="checkbox"
                            checked={party.includes(n)}
                            onChange={(e) =>
                              invite(e.target.checked ? [...party, n] : party.filter((x) => x !== n))
                            }
                          />
                          {n}
                        </label>
                      ))}
                      {!oldBook.length && <p>旧簿空白。</p>}
                      {oldBook.map((x: Row) => (
                        <article key={x.id}>
                          <h3>{x.claim}</h3>
                          <p>
                            {x.source}{x.about && "　·　" + x.about}
                            {x.verdict === "confirmed" ? "　确证" : x.verdict === "unverified" && (x.pending ? "　待证" : "　传闻")}
                            {!!x.shared?.length && "　已另传 " + x.shared.length + " 人"}
                            {x.used && "　" + x.used}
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
                                "出售 " + x.value * (x.verdict === "confirmed" ? 3 : 1) + " " + unit,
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
                              formatCalendarDay(x.due) + "收 " + x.income + " " + unit,
                              { id: x.id },
                              v.clock.day < x.due,
                            )}
                        </article>
                      ))}
                    </details>
                  </>
                )}
                {page === "hatred" && (
                  <>
                    <h2>恩怨簿</h2>
                    {Array.isArray(v.grudgeLedger) && v.grudgeLedger.length > 0 && (
                      <div data-testid="rain-unified-grudge" style={{ display: "grid", gap: 8, marginBottom: 14 }}>
                        {v.grudgeLedger.map((g: Row) => (
                          <article key={g.id}>
                            <h3>
                              <span style={{ fontSize: 12, marginRight: 6, opacity: 0.8 }}>
                                〔{g.categoryLabel} · {g.statusLabel}〕
                              </span>
                              {g.title}
                            </h3>
                            {g.detail && g.detail !== g.title && <p>{g.detail}</p>}
                          </article>
                        ))}
                      </div>
                    )}
                    {picker}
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
