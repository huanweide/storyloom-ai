"use client";
import { useEffect, useRef, useState } from "react";
import type { TowerView } from "@/core/game/rain-tower";
import { TownLeads, type KnownLead } from "./town-story/TownLeads";
import { notifyLedgerChanged } from "@/core/game/ledger-bus";
import { CaptiveCounter } from "./CaptiveCounter";
import { RainAuction } from "./RainAuction";
import { RainHeadquarters, CourtRail } from "./RainHeadquarters";
import { InnerCourt, NightBook, Slips } from "./RainOffice";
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
  ["悬赏壁", "风雨堂", "灯下悬着几张湿帖，朱印深浅不一。", "51"],
  ["情报阁", "情报柜", "柜上摆着茶，屏风两边各留一张椅子。", "16"],
  ["落雨轩", "行前", "按手中悬赏，记下接应与去处。", "19"],
  ["暗雨室", "归档", "事毕留一份见闻，楼里只存一份。", "17"],
  ["楼主内室", "帘后", "风掀珠帘，案头压着一柄黑骨扇。", "52"],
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
type Desk = NonNullable<NonNullable<TowerView["upper"]>["desk"]>;
function Cabinet({desk,run}: {desk: Desk; run: Run}) {
  const [selected,pick] = useState("");
  const row = desk.rows.find(r => r.id === selected) ?? desk.rows[0];
  const amount = (n: number) => n + " " + desk.currency;
  return (
    <section className="rt-cabinet" aria-label="情报柜">
      <small>钱囊　{amount(desk.balance)}{desk.protection && "　·　保帖在身"}</small>
      {desk.offers.length > 0 && <details>
        <summary>内线来信</summary>
        {desk.offers.map(o => <button key={o.id} onClick={() => void run("buy",o.id)}>
          {o.label} · {amount(18)}{desk.needsPass ? " · 交保帖" : ""}
        </button>)}
      </details>}
      {row ? <>
        <select aria-label="选情报" value={row.id} onChange={event => pick(event.target.value)}>
          {desk.rows.map(r => <option key={r.id} value={r.id}>
            {r.stage} · {r.source}　{r.claim.slice(0,16)}
          </option>)}
        </select>
        <p>{row.claim}</p>
        {row.check && <button className="rt-main" onClick={() => void run("check",row.id)}>
          {row.stage === "待证" ? "对证" : "查底"} · −2 体力
        </button>}
        {row.bids.map(b => (
          <article key={b.key} aria-label={b.label + "报价"}>
            <strong>{b.label}　{amount(b.price)}</strong>
            <div>
              <button onClick={() => void run("sell",row.id,b.key)}>{b.remainder ? "补尾" : "全卖"}</button>
              {!b.remainder && <>
                <button onClick={() => void run("half",row.id,b.key)}>半卖 · {Math.floor(b.price / 2)}</button>
                <button onClick={() => void run("forge",row.id,b.key)}>卖假</button>
              </>}
            </div>
          </article>
        ))}
        {!row.bids.length && <p>柜上无人再出价。</p>}
        {row.exchange && <div>
          {["留作把柄","抵账","换软肋","封入暗标"].map(x=>
            <button key={x} onClick={()=>void run("declare",row.id,x)}>{x}</button>)}
          {!desk.protection && <button onClick={() => void run("protect",row.id)}>换庇护</button>}
          {desk.redeem > 0 && <button onClick={() => void run("redeem",row.id)}>抵赎银</button>}
          {desk.jobs.map(job => <button key={job.id} onClick={() => void run("credit",row.id,job.id)}>
            抵赏 · {job.title}
          </button>)}
        </div>}
      </> : <p>柜上还没收着你的信。</p>}
      <details>
        <summary>暗账</summary>
        {desk.ledger.length ? desk.ledger.map((e,i) => <p key={i}>
          第{e.day}日　{e.note}　{e.amount ? (e.amount > 0 ? "+" : "") + amount(e.amount) : ""}
        </p>) : <p>账页尚空。</p>}
      </details>
    </section>
  );
}

const actions:Record<string,string>={
  inspect:"验印",take:"接单",bargain:"议价",claim:"交卷领赏",fund:"暗桩 · 14",expose:"揭假",assign:"转单",
  press:"压价",betray:"黑吃黑",fraud:"诈赏",wait:"候一更",repay:"还账",life:"买命",standin:"替死",launder:"洗银",
  buy:"买密报",check:"查证",half:"卖半卷",sell:"售出",forge:"卖假报",protect:"换庇护",credit:"抵赏",redeem:"抵赎银",
  audience:"求见楼主",skill:"请人出手",force:"硬闯",plan:"记入行前簿",report:"封卷归档",
};
export function UpperFloor({
  t,
  session,
  run: commit,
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
  const [auction,showAuction] = useState(false);
  const [pending,review]=useState<{op:string;id?:string;text?:string;label:string}>();
  const run:Run=async(op,id,text)=>{
    const label=op==="declare" ? text : actions[op];
    if(!label) return commit(op,id,text);
    const title=t.upper?.office?.orders.find(o=>o.id===id)?.title;
    const who=op==="skill" ? id : op==="assign" || op==="press" ? text : "";
    const name=op==="skill" ? t.upper?.office?.court.find(p=>p.name===id)?.action : label;
    review({op,id,text,label:[title,who,name||label].filter(Boolean).join(" · ")});
  };
  const [selectedPerson, selectPerson] = useState("沈照微");
  const [page, to] = useState(0),
    [text, write] = useState(""),
    [chosen, pick] = useState("");
  const gate = t.place === "gate",
    u = t.place === "upper" ? t.upper : undefined;
  const court = page === 4 && u?.audience ? u.office?.court : undefined;
  const current = court?.find(person => person.name === selectedPerson) ?? court?.[0];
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
      data-court={current ? "active" : undefined}
      style={{
        backgroundImage:
          "linear-gradient(90deg,#08151ecf,#0d151c36 60%),linear-gradient(0deg,#081219ed,transparent 45%),url(" +
          (page===4 && u?.office ? u.office.backdrop : "/weaver/ward/" + (gate ? "main" : art) + ".webp") + ")",
      }}
    >
      {u?.hq && (page===4 || page===3) && <CourtRail anchor={panel} h={u.hq} page={page}
        selected={current?.name} choose={selectPerson} locked={locked||!!pending}/>}
      <div className="rt-walk">
        <div className="rt-heading">
          <span>{gate ? "石阶 · 铁灯" : "听 雨 楼　 /　" + kicker}</span>
          <h1>{gate ? "登楼" : title}</h1>
          {current ? (
            <figure className="ro-focus">
              {current.image && <img src={current.image} alt={(current.label || current.name) + "立绘"} />}
              <figcaption><span>{current.role}</span>{current.name}</figcaption>
            </figure>
          ) : <p>{gate ? "一盏冷灯横过来，守卫拦住了去路。" : desc}</p>}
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
                {t.upper === undefined && (t.seal || t.grayPass) && (
                  <button onClick={() => void run("answer", "seal")}>{t.grayPass?"出示灰印":"出示雨纹印"}</button>
                )}
                {t.tune && <button onClick={() => void run("answer","tune")}>叩曲尾</button>}
                {t.friend && <button onClick={() => void run("answer","friend")}>报交情 · {t.friend}</button>}
                <button onClick={() => void run("force")}>硬闯</button>
                {t.warning && <p role="alert">{t.warning}</p>}
              </>
            ) : (
              u && (
                <>
                  {page === 0 && u.office && <Slips office={u.office} run={run} />}
                  {u.hq && page!==4 && <RainHeadquarters key={page} h={u.hq} run={commit} page={page} selected={selectedPerson}/>} 
                  {page === 0 && <details className="ro-board">
                    <summary>城中告示</summary>
                    <Board session={session} open={open} task={u} />
                  </details>}
                  {page === 1 && (
                    <>
                      {session && <button type="button" className="rt-auction-entry" onClick={()=>showAuction(true)}>拍卖会</button>}
                      {session && auction && <RainAuction key={session} sessionId={session} onChanged={sync} onClose={()=>{showAuction(false);sync()}}/>}
                      {u.desk && <Cabinet desk={u.desk} run={run} />}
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
                  {page === 2 && (!u.hq || active) &&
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
                  {page === 3 && u.office && <NightBook office={u.office} run={run} />}
                  {page === 3 && (!u.hq || done) &&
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
                      {u.audience ? (
                        <>
                          {session && <CaptiveCounter key={session} sessionId={session} disabled={locked}/>}
                          {u.office && <InnerCourt office={u.office} run={run} selected={selectedPerson} select={selectPerson} />}
                          {u.hq && <RainHeadquarters h={u.hq} run={commit} page={page} selected={selectedPerson}/>}
                          {session && (!u.office || u.office.court.some(c=>c.art==="shenzhaowei")) &&
                            <TidingsDesk sessionId={session} mode="host" onChanged={sync} />}
                        </>
                      ) : u.hq?.seal==="灰印" && t.seal ? (
                        <RainHeadquarters h={u.hq} run={commit} page={page} selected={selectedPerson}/>
                      ) : u.office?.warrant ? (
                        <button className="rt-main" onClick={()=>void run("audience",u.office?.warrant)}>呈上对牌</button>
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
      {pending && <div className="rh-confirm" role="alertdialog" aria-label="确认行动" onKeyDown={e=>{if(e.key==="Escape")review(undefined)}}>
        <section>
          <p>{pending.label}</p>
          <button autoFocus disabled={locked} onClick={()=>review(undefined)}>返回</button>
          <button className="rt-main" disabled={locked} onClick={()=>{
            review(undefined);
            void commit(pending.op,pending.id,pending.text);
          }}>确认</button>
        </section>
      </div>}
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
