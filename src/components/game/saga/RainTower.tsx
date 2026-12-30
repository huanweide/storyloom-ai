"use client";
import { useEffect, useRef, useState } from "react";
import type { TowerView } from "@/core/game/rain-tower";
import { TownLeads, type KnownLead } from "./town-story/TownLeads";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import { TidingsDesk } from "./TidingsDesk";
import "./RainTower.css";

type Run = (action: string, id?: string, text?: string) => Promise<void>;
type Scene = NonNullable<TowerView["group"]>;
export function Gathering({
  g,
  run,
  focus,
  stamina,
}: {
  g: Scene;
  run: Run;
  focus: (name: string) => void;
  stamina: number;
}) {
  const [reply, write] = useState("");
  const call = (act: string, text?: string) => void run(act, g.token, text);
  return (
    <div className="rt-group">
      {g.quotedBy && g.response && <small>{g.quotedBy}</small>}
      <p className="rt-quote">
        {g.response ||
          (g.hidden
            ? "绣帘遮住了你。杯盖一响，两人又低声说了起来。"
            : g.urgent
              ? "椅子翻倒在地，有人抓住了对方的手腕。"
              : "桌边几人凑得很近。你刚朝那边看了一眼，他们就压低了声音。")}
      </p>
      <div className="rt-faces">
        {g.members.map((m, i) =>
          m.known ? (
            <button key={m.token} onClick={() => focus(m.label)}>
              {m.label}　›
            </button>
          ) : (
            <span key={m.token}>
              {m.label} · {i + 1}
            </span>
          ),
        )}
      </div>
      {(g.said || g.prompted) && <p>你说「{g.said || g.prompted}」</p>}
      {g.word && <p className="rt-success">邻座低声道：“口信是「{g.word}」。”</p>}
      {g.joined && !g.said && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (reply.trim()) {
              call("reply", reply);
              write("");
            }
          }}
        >
          <input
            value={reply}
            aria-label="席间接话"
            maxLength={160}
            onChange={(e) => write(e.target.value)}
            placeholder="你想怎么接这句话？"
          />
          <button className="rt-main" disabled={!reply.trim()}>
            接话
          </button>
        </form>
      )}
      <div className="rt-actions">
        {!g.joined && !g.urgent && !g.heard && (
          <>
            {!g.hidden && !g.overheard && <button onClick={() => call("overhear")}>旁听</button>}
            {!g.hidden && (
              <button disabled={stamina < 1} onClick={() => call("hide")}>
                藏帘 · −1 体力
              </button>
            )}
            <button className={g.hidden ? "rt-main" : ""} onClick={() => call("listen")}>
              {g.hidden ? "隔帘偷听" : "凑近偷听"}
            </button>
          </>
        )}
        {!g.joined && <button onClick={() => call("join")}>{g.urgent ? "上前问缘由" : "坐下搭话"}</button>}
        <button onClick={() => call("break")}>
          {g.urgent ? "打断冲突" : g.joined ? "告辞散席" : "打断谈话"}
        </button>
      </div>
    </div>
  );
}
const rooms = [
  ["悬赏壁", "风雨堂", "接榜问价，与城中同一笔委托。", "51"],
  ["听风阁", "情报柜", "柜上摆着茶，屏风两边各留一张椅子。", "16"],
  ["落雨轩", "行前", "按手中悬赏，记下接应与去处。", "19"],
  ["暗雨室", "归档", "事毕留一份见闻，楼里只存一份。", "17"],
  ["楼主内室", "帘后", "只闻其声，不见其人。", "52"],
] as const;
type Offer = {
  id: string;
  kind: string;
  state: string;
  title: string;
  giver: string;
  summary: string;
  location: string;
  currentPay?: number;
  basePay: number;
};
function Board({
  session,
  open,
  task,
}: {
  session: string;
  open: (id?: string) => void;
  task: TowerView["upper"];
}) {
  const [rows, set] = useState<KnownLead[]>(),
    [error, fail] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    fail(false);
    fetch("/api/game/world/tasks?sessionId=" + encodeURIComponent(session), {
      cache: "no-store",
      signal: ctrl.signal,
    })
      .then((r) => r.json())
      .then((v) => {
        if (!v.ok || !Array.isArray(v.offers)) throw Error();
        const posts: KnownLead[] = v.offers
          .filter((o: Offer) => o.kind === "bounty" && ["open", "negotiating"].includes(o.state))
          .map((o: Offer) => ({
            token: o.id,
            kind: "bounty",
            title: o.title,
            detail: o.summary,
            sourceLabel: o.giver + " · " + o.location,
            status: o.state === "negotiating" ? "active" : "new",
            when: (o.currentPay ?? o.basePay) + " " + v.wallet.currency,
            canOpen: true,
          }));
        set(posts);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail(true);
      });
    return () => ctrl.abort();
  }, [session, attempt, task]);
  return (
    <>
      <div className="rt-actions">
        <button onClick={() => open()}>
          打开任务栏{task?.active.length ? " · 手中 " + task.active.length + " 单" : ""}
        </button>
      </div>
      {error ? (
        <button onClick={() => retry((n) => n + 1)}>榜单未取到 · 重看</button>
      ) : rows === undefined ? (
        <p>正在核对告示…</p>
      ) : rows.length ? (
        <TownLeads rows={rows} onOpen={open} />
      ) : (
        <p>今日的悬赏已揭完。</p>
      )}
      {task?.active.map((t) => (
        <button key={t.id} onClick={() => open(t.id)}>
          手中 · {t.title} ›
        </button>
      ))}
    </>
  );
}
export function UpperFloor({
  t,
  session,
  run,
  locked,
  open,
  intel,
  book,
  error,
}: {
  t: TowerView;
  session: string;
  run: Run;
  locked: boolean;
  open: (id?: string) => void;
  intel: () => void;
  book: { id: string; claim: string; used?: string; thread?: string }[];
  error: string;
}) {
  const [page, to] = useState(0),
    [text, write] = useState(""),
    [chosen, pick] = useState("");
  const gate = t.place === "gate",
    u = t.place === "upper" ? t.upper : undefined;
  const oldBook = book.filter(r => !r.thread && !r.used).slice(0, 6);
  const sync = () => notifyLedgerChanged("rain");
  const [title, kicker, desc, art] = rooms[page];
  const active = u?.active.find((x) => x.id === chosen) ?? u?.active[0],
    done = u?.done.find((x) => x.id === chosen) ?? u?.done[0];
  const link = u?.done.find((x) => x.report);
  const panel = useRef<HTMLDivElement>(null);
  const switchRoom = (i: number) => {
    to(i);
    write("");
    pick("");
    panel.current?.scrollTo?.(0, 0);
  };
  const select = (id: string) => {
    pick(id);
    write("");
  };
  const submit = (action: string, id: string) => void run(action, id, text);
  return (
    <div
      className="rv-stage rc-stage rt-upper"
      data-upper={gate ? "盘问" : title}
      style={{
        backgroundImage:
          "linear-gradient(90deg,#08151ecf,#0d151c36 60%),linear-gradient(0deg,#081219ed,transparent 45%),url(/weaver/ward/" +
          (gate ? "main" : art) +
          ".webp)",
      }}
    >
      <div className="rt-walk">
        <div className="rt-heading">
          <span>{gate ? "石阶 · 铁灯" : "风 雨 楼　 /　" + kicker}</span>
          <h1>{gate ? "登楼" : title}</h1>
          <p>{gate ? "一盏冷灯横过来，守卫拦住了去路。" : desc}</p>
        </div>
        <div className="rt-scroll" ref={panel}>
          <fieldset disabled={locked} className="rt-paper">
            {gate ? (
              <>
                <small>守卫盘问</small>
                <h2>“谁引你来的？”</h2>
                {t.phrase && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (text.trim()) submit("answer", "word");
                    }}
                  >
                    <input
                      maxLength={40}
                      aria-label="回答口信"
                      value={text}
                      onChange={(e) => write(e.target.value)}
                      placeholder="低声说出口信…"
                    />
                    <button className="rt-main" disabled={!text.trim()}>
                      对暗号
                    </button>
                  </form>
                )}
                {t.phrase && <button onClick={() => write(t.phrase || "")}>忆起口信 · {t.phrase}</button>}
                {t.sponsor && (
                  <button onClick={() => void run("answer", "sponsor")}>报引荐 · {t.sponsor}</button>
                )}
                {t.upper === undefined && t.seal && (
                  <button onClick={() => void run("answer", "seal")}>出示雨纹印</button>
                )}
                {t.warning && <p role="alert">{t.warning}</p>}
              </>
            ) : (
              u && (
                <>
                  {page === 0 && <Board session={session} open={open} task={u} />}
                  {page === 1 && (
                    <>
                      {session && <TidingsDesk sessionId={session} mode="broker" onChanged={sync} />}
                      <button onClick={intel}>翻阅情报簿</button>
                      {oldBook.length > 0 && (
                        <details>
                          <summary>旧簿摘抄</summary>
                          {oldBook.map(r => <p className="rt-record" key={r.id}>{r.claim}</p>)}
                        </details>
                      )}
                    </>
                  )}
                  {page === 2 &&
                    (active ? (
                      <>
                        <h2>行前安排</h2>
                        <select
                          aria-label="选择手中悬赏"
                          value={active.id}
                          onChange={(e) => select(e.target.value)}
                        >
                          {u.active.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.title}
                            </option>
                          ))}
                        </select>
                        <p>去处 · {active.location}</p>
                        {active.plan && <p className="rt-record">已记 · {active.plan}</p>}
                        <textarea
                          value={text}
                          maxLength={180}
                          aria-label="行前安排"
                          placeholder="写下打算、接应的人和缺口…"
                          onChange={(e) => write(e.target.value)}
                        />
                        <button
                          className="rt-main"
                          disabled={!text.trim() || active.plan === text.trim()}
                          onClick={() => submit("plan", active.id)}
                        >
                          记入这份悬赏的行前簿
                        </button>
                        <button onClick={() => open(active.id)}>查看任务</button>
                      </>
                    ) : (
                      <>
                        <p>手上还没接悬赏。</p>
                        <button onClick={() => switchRoom(0)}>去悬赏壁</button>
                      </>
                    ))}
                  {page === 3 &&
                    (done ? (
                      <>
                        <h2>已领赏的案卷</h2>
                        <select
                          aria-label="选择已办悬赏"
                          value={done.id}
                          onChange={(e) => select(e.target.value)}
                        >
                          {u.done.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.title}
                            </option>
                          ))}
                        </select>
                        <p>
                          已领 {done.pay} {done.currency}
                        </p>
                        {done.report ? (
                          <p className="rt-record">{done.report}</p>
                        ) : (
                          <>
                            <textarea
                              aria-label="交差见闻"
                              value={text}
                              maxLength={180}
                              placeholder="写下此行的见闻…"
                              onChange={(e) => write(e.target.value)}
                            />
                            <button
                              disabled={!text.trim()}
                              className="rt-main"
                              onClick={() => submit("report", done.id)}
                            >
                              封卷归档
                            </button>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <p>尚无已领赏的案卷。弃单不入卷。</p>
                        <button onClick={() => open()}>回看任务</button>
                      </>
                    ))}
                  {page === 4 && (
                    <>
                      <h2>一帘之隔</h2>
                      {u.audience ? (
                        <>
                          <p className="rt-record">帘后的人听见雨纹印在案上一磕，示意门童退下。</p>
                          {session && <TidingsDesk sessionId={session} mode="host" onChanged={sync} />}
                        </>
                      ) : link ? (
                        <>
                          <p>帘后传来一个声音。“把那宗案子的卷宗递进来。”</p>
                          <button className="rt-main" onClick={() => void run("audience", link.id)}>
                            递卷 · {link.title}
                          </button>
                        </>
                      ) : (
                        <>
                          <p>门童摇头。“先拿一份办结的卷宗来。”</p>
                          <button onClick={() => switchRoom(3)}>去暗雨室</button>
                        </>
                      )}
                    </>
                  )}
                </>
              )
            )}
          </fieldset>
        </div>
      </div>
      <div className="rt-toast" role="status">
        {error || t.last}
      </div>
      <fieldset className="rt-nav" disabled={locked}>
        {!gate &&
          rooms.map(([name], i) => (
            <button key={name} aria-pressed={i === page} onClick={() => switchRoom(i)}>
              {name}
            </button>
          ))}
        <button onClick={() => void run("back")}>‹ {gate ? "退下" : "下楼"}</button>
      </fieldset>
    </div>
  );
}
