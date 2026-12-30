"use client";
import {ageMark} from "./role-age";
import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { fixedPortraitOf } from "@/core/game/portrait-library";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { NOTE_VIAS, type NoteVia } from "@/core/game/rain-note";
import type { RainProps } from "./RainVenue";
import { gameAudio } from "./game-audio";
import { Gathering } from "./RainTower";
import { FloorPlan } from "./RainHeadquarters";
import { RainTableActions } from "./RainTableActions";
import css from "./RainDesk.module.css";
import "./RainLive.css";

type Row = Record<string, any>;
const rooms: ReadonlyArray<{ id: string; title: string; sub: string; icon: string; img: string }> = [
  { id: "hall", title: "花厅", sub: "寻欢 · 听曲 · 迎客", icon: "灯", img: "/weaver/ward/56.webp" },
  { id: "chamber", title: "雅间", sub: "私谈 · 入席", icon: "帘", img: "/weaver/ward/hall.webp" },
  { id: "loft", title: "花阁", sub: "隔帘抚琴 · 邀约", icon: "琴", img: "/weaver/ward/52.webp" },
  { id: "quiet", title: "静室", sub: "理账 · 规矩 · 疗伤", icon: "静", img: "/weaver/ward/19.webp" },
  { id: "yard", title: "教习院", sub: "研习七艺 · 升阶", icon: "袖", img: "/weaver/ward/court.webp" },
  { id: "bath", title: "浴房", sub: "温汤洗尘 · 梳妆", icon: "汤", img: "/weaver/ward/34.webp" },
  { id: "room", title: "厢房", sub: "夜榻歇息 · 留信", icon: "榻", img: "/weaver/ward/night/guest.webp" },
  { id: "ledger", title: "账房", sub: "分成 · 赎身 · 花榜", icon: "账", img: "/weaver/ward/16.webp" },
  { id: "alley", title: "暗巷", sub: "打探 · 劫财 · 私通", icon: "巷", img: "/weaver/ward/75.webp" },
];
export function RainRooms({ room, move }: { room: string; move: (id: string) => void }) {
  return (
    <nav className="rl-rooms" aria-label="楼内去处">
      {rooms.map((r) => (
        <button key={r.id} aria-current={room === r.id ? "page" : undefined} onClick={() => move(r.id)} title={r.sub}>
          <span className="rl-room-ico" style={{ backgroundImage: `linear-gradient(180deg, rgba(16,10,12,.2), rgba(16,10,12,.72)), url("${r.img}")` }} aria-hidden="true">
            {r.icon}
          </span>
          <span className="rl-room-txt">{r.title}</span>
        </button>
      ))}
    </nav>
  );
}
export function RainEdgeRail({ room, move }: { room: string; move: (id: string) => void }) {
  return (
    <aside className="rl-edge-rail" aria-label="楼内九区快切">
      <div className="rl-edge-head">
        <span className="rl-edge-mark" aria-hidden="true">廊</span>
        <b>楼内九区</b>
      </div>
      <div className="rl-edge-list">
        {rooms.map((r) => (
          <button
            key={r.id}
            type="button"
            className="rl-edge-item"
            aria-current={room === r.id ? "page" : undefined}
            onClick={() => move(r.id)}
            title={`${r.title} · ${r.sub}`}
          >
            <span
              className="rl-edge-thumb"
              style={{ backgroundImage: `linear-gradient(180deg, rgba(12,8,9,.18), rgba(12,8,9,.72)), url("${r.img}")` }}
              aria-hidden="true"
            >
              {r.icon}
            </span>
            <span className="rl-edge-meta">
              <b>{r.title}</b>
              <small>{r.sub}</small>
            </span>
          </button>
        ))}
      </div>
    </aside>
  );
}
const subscribe = (cb: () => void) => gameAudio.subscribe(cb);
function playing() {
  return gameAudio.getBgmMuted()
    ? "已静音"
    : gameAudio.getRainPaused()
      ? "歇曲"
      : gameAudio.getCurrentSong()?.title || "";
}
function Headshot({ name, p, kind = "" }: { name: string; p: RainProps; kind?: string }) {
  const override = p.roster.data?.portraits?.[name],
    card = p.people.find((x) => x.name === name)?.card;
  const fixed = fixedPortraitOf(name);
  const src =
    override === "custom" && p.sagaId
      ? "/api/game/saga/" + encodeURIComponent(p.sagaId) + "/characters/avatar?name=" + encodeURIComponent(name)
      : card?.avatarUrl || fixed || override;
  const [failed, fail] = useState("");
  const url = failed === src ? fixed : src;
  return (
    <span className={"rl-face " + kind}>
      {url && url !== failed ? <img src={url} alt={name} onError={() => fail(url)} /> : name.slice(0, 1)}
    </span>
  );
}
function Level({ label, value }: { label: string; value: number }) {
  return (
    <div className="rl-level">
      <span>{label}</span>
      <meter min="0" max="100" value={value} />
      <b>{value}</b>
    </div>
  );
}
export function RainLive(p: RainProps) {
  const v = p.roster.data as Row | undefined,
    live = v?.live,
    seat = v?.seat as Row | undefined;
  const atSeat = p.room === "chamber" && !!seat;
  const [focus, pick] = useState(p.initialFocus || ""),
    [note, write] = useState(""),
    [noteVia, setNoteVia] = useState<NoteVia>("xiaoman"),
    [text, say] = useState(""),
    [showLedger, setShowLedger] = useState(false);
  const [notice, tell] = useState(""),
    [busy, wait] = useState(false),
    [area, open] = useState(p.workFirst ? "work" : "stage"),
    [terms, term] = useState("normal");
  const mutex = useRef(false),
    blocked = busy || p.locked;
  const song = useSyncExternalStore(subscribe, playing, () => "");
  const list: Row[] = v?.performers || [],
    guests: Row[] = live?.guests || [];
  const stage = live?.stage,
    unit = v?.currency || "灵石",
    group = v?.tower?.group;
  const due = live?.appointment;
  const chosen =
    list.find((x) => x.name === focus) ||
    list.find((x) => due?.ready && x.name === due.name) ||
    list.find((x) => x.name === stage) ||
    list[0];
  const guest = guests.find((x) => x.name === focus) || guests[0];
  const person = atSeat ? seat : area === "work" && guest ? guest : chosen;
  const name = person?.name || "",
    performer = stage === name,
    me = v?.actor?.name;
  const heard = v?.recitals?.some((x: Row) => x.name === name && x.heard);
  const openCard = (n: string) => requestCharacterCard(n, list.find((x) => x.name === n)?.preview);
  const move = (id: string) => {
    if (id === p.room) {
      open("stage");
      return;
    }
    p.go(id);
  };
  const switchTo = (n: string, tab = "stage") => {
    pick(n);
    open(tab);
    write("");
    tell("");
  };
  async function act(op: string, args: Row = {}, then?: () => void) {
    if (!p.roster.qinglouAct || p.locked || mutex.current) return;
    mutex.current = true;
    wait(true);
    tell("");
    try {
      const msg = await p.roster.qinglouAct(op, atSeat ? { name: seat.name, ...args } : args);
      tell(msg);
      if (op === "talk") say("");
      if (op === "hall_note") write("");
      if (op === "hall_song" || (op === "parlor" && args.id === "show" && seat?.program === "琴"))
        gameAudio.playRain((args.name || name) === "白蘅" ? "curtain" : "window");
      if (
        (op === "perform" && args.id === "qin") ||
        (op === "attend" && args.id === "music") ||
        (op === "hall_work" && args.id === "qin")
      )
        gameAudio.playRain("window");
      then?.();
    } catch (err) {
      tell(err instanceof Error ? err.message : "此刻无法行动");
    } finally {
      mutex.current = false;
      wait(false);
    }
  }
  const button = (op: string, label: string, args: Row = {}, disabled = false, cls?: string) => (
    <button type="button" disabled={blocked || disabled} className={cls} onClick={() => void act(op, args)}>
      {label}
    </button>
  );
  const enter = (op: string, name: string, id = "") => void act(op, { name, id }, () => move("chamber"));
  const [pending,review]=useState<{op:string;id:string;label:string}>();
  const towerAction = async (op: string, id = "", text = "") =>
    act("tower_" + op, { id, text }, () => {
      if (op === "stairs") open("stage");
    });
  const offer=(op:string,label:string,id="")=>review({op,id,label});
  const chip = (id: string, label: string) => (
    <button aria-pressed={area === id} onClick={() => open(area === id ? "stage" : id)}>
      {label}
    </button>
  );
  const face = (n: string, kind = "") => <Headshot key={n} name={n} p={p} kind={kind} />;
  const years=(n:string)=>ageMark(n===me?v?.actor?.age:
    (seat?.name===n?seat?.age:undefined)??list.find(r=>r.name===n)?.age??
    guests.find(r=>r.name===n)?.age??p.people.find(r=>r.name===n)?.card?.age);
  const guestLine = guest?.opening || "";
  const reply = live?.messages?.[name]?.reply;
  const empty = !v || !live;
  const picture = (n: string, sub: string) => (
    <button className="rl-portrait" onClick={() => openCard(n)} aria-label={"查看" + n + "人物卡"}>
      {face(n, "rl-art")}
      <span className="rl-portrait-name">
        <small>{sub} · {years(n)}</small>
        <b>{n}</b>
      </span>
    </button>
  );
  const current = stage === me ? live?.duty : list.find((x) => x.name === stage)?.work;
  const eventLine = notice || p.error || p.roster.warning || live?.buzz?.[0] || "";
  const pay = seat?.pay;
  const nav = <RainRooms room={p.room} move={move} />;
  const status = (
    <div className="rl-line" role="status" aria-live="polite">
      {busy ? "稍候，席间正有回音…" : eventLine || p.message || "雨打檐铃，曲台亮了灯。"}
    </div>
  );
  const floor = (
    <div className="rl-hall">
      <div className="rl-feature">
        {chosen && picture(name, performer ? "曲台正演" : chosen.guest ? "客座 · 候场" : "楼中 · 候场")}
        {chosen ? (
          <section className="rl-copy">
            <div className="rl-kicker">
              <em>{chosen.art}</em> {chosen.role} · {ageMark(chosen.age)}　{chosen.only ? "只应清席" : "可约雅席"}
            </div>
            <h2>《{chosen.work}》</h2>
            <p>{reply ? "回笺　「" + reply + "」" : chosen.appearance || chosen.background}</p>
            {reply && live?.messages?.[name]?.via && (
              <small className="rl-via-hint">
                {live.messages[name].via === "flower"
                  ? "夹在花里"
                  : live.messages[name].via === "wait"
                    ? "等散场亲手递的"
                    : "托小满转交"}
                {" · "}
                {live.messages[name].witnesses?.length
                  ? live.messages[name].witnesses.join("、") + "知道"
                  : "没有旁人经手"}
              </small>
            )}
            <div className="rl-actions">
              {chosen.art === "琴" && !seat && (
                <button
                  className="rl-primary"
                  disabled={!heard && (v?.balance || 0) < 8}
                  onClick={() => act("hall_song", { name })}
                >
                  {heard ? "重听此曲" : "点曲 · 8 " + unit}
                </button>
              )}
              {heard &&
                performer &&
                !seat &&
                !live?.heardWorks?.includes(chosen.work) &&
                button("hall_hear", "细听 · 体力 −1", { name }, v?.actor?.stamina < 1)}
              {!seat && !chosen.only && (
                <button
                  className={chosen.art === "琴" ? "" : "rl-primary"}
                  disabled={(v?.balance || 0) < chosen.price}
                  onClick={() => enter("hall_book", name, "open")}
                >
                  {chosen.art === "琴" ? "琴席" : "雅席"} · {chosen.price}
                </button>
              )}
              {!seat && (
                <button
                  className={chosen.only && chosen.art !== "琴" ? "rl-primary" : ""}
                  disabled={(v?.balance || 0) < chosen.price}
                  onClick={() => enter("hall_book", name, "arts")}
                >
                  清席赏艺 · {chosen.price}
                </button>
              )}
              {seat && (
                <button className="rl-primary" onClick={() => move("chamber")}>
                  续席 · {seat.name} · {ageMark(seat.age)}
                </button>
              )}
            </div>
            <div className="rl-flowers">
              {!seat &&
                !chosen.guest &&
                !due &&
                button("hall_reserve", v?.clock?.period === 3 ? "约明日午间" : "约下一时段", { name })}
              {live?.tips?.[name] ? (
                <small>
                  已赠 {live.tips[name]} {unit}的花
                </small>
              ) : (
                <>
                  <span>赠花</span>
                  {[10, 30, 100].map((x) => (
                    <button
                      key={x}
                      disabled={(v?.balance || 0) < x}
                      onClick={() => act("hall_tip", { id: String(x), name })}
                    >
                      {x}
                    </button>
                  ))}
                  <small>{unit}</small>
                </>
              )}
            </div>
            {!reply && (
              <>
                <div className="rl-vias" role="group" aria-label="花笺怎么送">
                  {NOTE_VIAS.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      aria-pressed={noteVia === v.id}
                      disabled={v.id === "flower" && !live?.tips?.[name]}
                      title={v.cost + " · " + v.risk}
                      onClick={() => setNoteVia(v.id)}
                    >
                      {v.label}
                      {v.id === "flower" && !live?.tips?.[name] ? " · 先赠花" : ""}
                    </button>
                  ))}
                </div>
                <form
                  className="rl-write"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (note.trim()) void act("hall_note", { name, text: note, id: noteVia });
                  }}
                >
                  <input
                    aria-label="花笺"
                    maxLength={120}
                    placeholder={"写给" + name + "的花笺…"}
                    value={note}
                    onChange={(e) => write(e.target.value)}
                  />
                  <button disabled={!note.trim()}>递笺</button>
                </form>
                <small className="rl-via-hint">
                  {noteVia === "flower"
                    ? live?.tips?.[name]
                      ? "夹在花里送去，厅里有人看得见。"
                      : "先给" + name + "赠一朵花，才夹得住笺。"
                    : noteVia === "xiaoman"
                      ? "小满替你送，快；她会记住你在找" +
                        name +
                        "。" +
                        ((live?.favors || 0) > 0 ? "已欠小满 " + live.favors + " 个人情。" : "")
                      : "自己等到散场，多耗一个时段；夜里闭馆就等到开厅再递。"}
                </small>
              </>
            )}
          </section>
        ) : (
          <p>此刻曲台无人。去台下坐坐吧。</p>
        )}
      </div>
      <aside className="rl-sounds">
        <h3>满堂动静</h3>
        {(live?.unsent || []).slice(-2).map((u: Row, i: number) => (
          <small className="rl-unsent" key={i}>
            未送出的笺 · {u.name}：{u.text}
          </small>
        ))}
        {due && (
          <>
            <button className="rl-now" onClick={() => switchTo(due.name)}>
              {due.name} · {ageMark(list.find(r=>r.name===due.name)?.age)} · {due.ready ? "已赴约" : due.label + " 有约"}
            </button>
            <div className="rl-actions">
              {!due.ready && !seat && p.wait && (
                <button onClick={p.wait}>{v?.clock?.period === 3 ? "等到天明" : "等到约时"}</button>
              )}
              {button("hall_cancel", "撤约")}
            </div>
          </>
        )}
        {stage && (
          <button className="rl-now" onClick={() => (stage === me ? open("work") : switchTo(stage))}>
            <small>台上　{stage} · {years(stage)}</small>
            <b>{current}</b>
          </button>
        )}
        {group && (
          <button className="rl-hear" data-testid="hall-gathering" onClick={() => open("group")}>
            <i>{group.mark === "!" ? "！" : "？"}</i>
            {group.label}
          </button>
        )}
        {guests.map((x) => (
          <button className="rl-now" onClick={() => switchTo(x.name, "work")} key={x.name}>
            {x.name} · {ageMark(x.age)}　递来了名帖 ›
          </button>
        ))}
        {p.people
          .filter((x) => x.name !== stage && !guests.some((g) => g.name === x.name))
          .slice(0, 2)
          .map((x) => (
            <button className="rl-now" key={x.name} onClick={() => p.talk?.(x.name)}>
              {x.name} · {years(x.name)} · {x.activity || "在席间歇脚"}
            </button>
          ))}
        <div className="rl-actions">
          {!seat &&
            !live?.toasted &&
            (!live?.wine
              ? button("hall_wine", "叫酒 · 6", {}, (v?.balance || 0) < 6)
              : name && button("hall_toast", "敬" + name + "一杯", { name }))}
          <button onClick={p.observe}>留意动静</button>
        </div>
        {p.inspect && (
          <button onClick={p.inspect.run}>
            {p.inspect.label}
          </button>
        )}
        {!!live?.ledger?.length && (
          <div className="rl-ledger" data-testid="hall-ledger">
            <button
              className="rl-ledger-head"
              aria-expanded={showLedger}
              onClick={() => setShowLedger((x) => !x)}
            >
              谁知道这件事 · {live.ledger.length} 件
            </button>
            {showLedger &&
              live.ledger.map((row: Row, i: number) => (
                <small className="rl-ledger-row" key={i}>
                  {row.line}
                  <em>当面 · {row.parties.join("、") || "—"}</em>
                  <em>听说 · {row.seen.join("、") || "无"}</em>
                </small>
              ))}
          </div>
        )}
      </aside>
    </div>
  );
  const work = v && (
    <div className="rl-work">
      {guest && picture(guest.name, guest.visits ? "熟客来访" : "递帖求见")}
      <section className="rl-copy">
        {!v.member ? (
          <>
            <h2>向九娘投帖</h2>
            <p>领牌后先卖艺，自行决定是否接受私邀。</p>
            <div className="rl-actions">
              <button aria-pressed={terms === "normal"} onClick={() => term("normal")}>
                自留三成 · 赎身 300
              </button>
              <button aria-pressed={terms === "share"} onClick={() => term("share")}>
                自留四成 · 赎身 500
              </button>
            </div>
            <button className="rl-primary" disabled={!!seat} onClick={() => act("join", { id: terms })}>
              签活契 · 领牌
            </button>
          </>
        ) : (
          <>
            <div className="rl-kicker">
              {v.rank}　{v.art ? "只接才艺席" : "私邀另议"}　·　自留 {Math.round(v.share * 10)} 成
            </div>
            {seat ? (
              <button onClick={() => move("chamber")}>续席 · {seat.name} · {ageMark(seat.age)}</button>
            ) : guest ? (
              <>
                <h2>
                  {guest.name} <small>{guest.role} · {ageMark(guest.age)}</small>
                </h2>
                <p>「{guestLine}」</p>
                <p>{guest.appearance}</p>
                <div className="rl-actions">
                  <button
                    className="rl-primary"
                    disabled={v.actor.stamina < 10}
                    onClick={() => enter("hall_host", name)}
                  >
                    迎入雅间 · 体力 −4
                  </button>
                  {button("hall_decline", "婉谢", { name })}
                  <button onClick={() => openCard(name)}>看人物</button>
                </div>
                {v.actor.stamina < 10 && <p>至少留 10 体力才够迎客和招待。</p>}
              </>
            ) : live?.duty ? (
              <>
                <h2>这一班已尽</h2>
                <p>去教习院习艺，或等下一时段再挂牌。</p>
                <button onClick={p.wait}>下一时段</button>
              </>
            ) : (
              <>
                <h2>今夜如何应值？</h2>
                <p>登台耗 3 体力，按才艺分赏。挂牌候客不耗体力。</p>
                <div className="rl-actions">
                  {[
                    ["wait", "挂牌候客"],
                    ["qin", "抚琴"],
                    ["qi", "摆残局"],
                    ["shu", "题扇"],
                    ["hua", "写照"],
                  ].map(([id, t]) => (
                    <button
                      className={id === "wait" ? "rl-primary" : ""}
                      key={id}
                      disabled={id !== "wait" && v.actor.stamina < 3}
                      onClick={() => act("hall_work", { id })}
                    >
                      {t}
                      {id !== "wait" ? " · " + (v.qinglou?.skills?.[id]?.lv || 1) + "级" : ""}
                    </button>
                  ))}
                </div>
              </>
            )}
            <p>
              累计实收 {v.earnings} {unit}　·　接待 {v.served} 席　·　赎身 {v.redeem}
            </p>
            {!seat && (
              <div className="rl-actions">
                <button onClick={() => move("yard")}>去教习院</button>
                {button("rest", "休息一时段", {}, v.actor.stamina >= 100)}
                {chip("redeem", "议赎身")}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
  const table = atSeat && (
    <div className="rl-table" data-testid="rain-seat">
      <div className="rl-left">
        {picture(name, seat.inner ? "内房" : seat.host ? "此席来客" : seat.only ? "清席 · 只赏艺" : "相约入席")}
        <Level label="满意" value={seat.score} />
        {seat.agreed && <Level label="亲密" value={seat.closeness} />}
        <small>
          {seat.role} · {ageMark(seat.age)} ·{" "}
          {seat.host ? "预估实收 " + pay?.income + " " + unit : "席钱已付 " + seat.price + " " + unit}
        </small>
        <div className="rl-actions">
          {button(
            "finish",
            seat.host ? "收席结账" : "散席休息",
            {},
            seat.host ? !seat.progress.ready : !seat.lines.length,
            "rl-primary",
          )}
          {chip("leave", "提前散席")}
        </div>
      </div>
      <section className="rl-interact">
        <div className={css.stageColumn}>
          <RainTableActions key={name + (seat.agreed ? "yes" : "no")} v={v!} busy={blocked} button={button} />
        </div>
        <div className="rl-log">
          {[...seat.lines].reverse().map((l: Row, i: number) => (
            <p key={i}>
              <small>{l.text}</small>
              {l.reply}
            </p>
          ))}
          {!seat.inner && <p>{seat.opening}</p>}
        </div>
      </section>
    </div>
  );
  let content: ReactNode = atSeat ? table : floor;
  if (area === "work") content = work;
  if (area === "group" && group)
    content = (
      <section className="rl-focus">
        <h2>{group.label}</h2>
        <Gathering g={group} run={towerAction} focus={openCard} stamina={v!.actor.stamina} />
      </section>
    );
  if (area === "board")
    content = (
      <section className="rl-focus">
        <h2>花榜</h2>
        {(v?.board || []).map((x: Row, i: number) => (
          <button
            className="rl-rank"
            key={x.name}
            onClick={() => (list.find((y) => y.name === x.name) ? switchTo(x.name) : openCard(x.name))}
          >
            {i + 1}
            {face(x.name)}
            {x.name}
            <small>{x.score || 0} 分</small>
          </button>
        ))}
      </section>
    );
  if (area === "screen")
    content = (
      <section className="rl-focus">
        <h2>屏风后</h2>
        <p>楼梯拐角藏着一扇窄门。帘后传来杯盏相碰的声音。</p>
        {pending && <aside role="alertdialog" aria-label="确认行动">
          <p>{pending.label}</p>
          <button onClick={()=>review(undefined)}>返回</button>
          <button onClick={()=>{review(undefined);void towerAction(pending.op,pending.id)}}>确认</button>
        </aside>}
        <button onClick={p.observe}>驻足细听</button>
        {p.roster.data?.tower?.daybook?.trails.map(job =>
          <div key={job.id}>
            <button onClick={()=>offer("trail","跟查 · "+job.title,job.id)}>跟查 · {job.title}</button>
            <FloorPlan id={job.id} run={towerAction}/>
          </div>
        )}
        {p.roster.data?.tower?.daybook && <>
          {v?.tower.daybook.waiting && <button onClick={()=>offer("wait","候一更")}>候一更</button>}
          <button disabled={v?.tower.daybook.reserved} onClick={()=>offer("reserve","包场 · 60")}>包场 · 60</button>
          <button disabled={v?.tower.daybook.tipped} onClick={()=>offer("tip","打点 · 8")}>打点 · 8</button>
          <button disabled={v?.tower.daybook.covered} onClick={()=>offer("protect_fee","保护费 · 20")}>保护费 · 20</button>
          <details>
            <summary>明账 · 实收 {v?.tower.daybook.net} {unit}</summary>
            {p.roster.data.tower.daybook.rows.map((entry,index)=>
              <p key={index}>{entry.when}　{entry.label}　{entry.amount} {unit}</p>
            )}
          </details>
        </>}
        {v?.tower?.sources?.map((source: {key:string; label:string}) => (
          <button key={source.key} onClick={() => offer("listen_in",source.label+" · −2 体力",source.key)}>
            {source.label} · −2 体力
          </button>
        ))}
        {v?.tower && !v.tower.access && <button onClick={() => offer("force","硬闯")}>硬闯</button>}
        {v?.tower && (
          <button onClick={() => towerAction("stairs")}>{v.tower.access ? "推开暗门" : "试探门环"}</button>
        )}
        <button onClick={() => move("chamber")}>去雅间</button>
      </section>
    );
  if (area === "record")
    content = (
      <section className="rl-focus">
        <h2>席间记事</h2>
        <p>
          {p.time}　·　钱囊 {v?.balance} {unit}　·　体力 {v?.actor.stamina}
        </p>
        {live?.lastTable ? (
          <p>{live.lastTable.summary}</p>
        ) : (
          v?.receipt && (
            <p>
              上席 · {v.receipt.name}　实收 {v.receipt.income} {unit}
            </p>
          )
        )}
        {live?.buzz?.map((line: string, i: number) => (
          <p key={i}>{line}</p>
        ))}
        {p.trail?.slice(-3).map((line, i) => (
          <p key={i}>{line}</p>
        ))}
        {p.wait && !seat && <button onClick={p.wait}>下一时段</button>}
        {p.records && <button onClick={p.records}>往事</button>}
      </section>
    );
  if (area === "leave" || area === "redeem")
    content = (
      <section className="rl-focus">
        <h2>{area === "leave" ? "就此散席？" : "付清赎身银？"}</h2>
        <p>
          {area === "leave"
            ? "提前离开无收入，席钱不退，消耗一个时段。"
            : "赎身需 " + v?.redeem + " " + unit + "，结清后不再挂牌。"}
        </p>
        <button onClick={() => act(area === "leave" ? "cancel" : "redeem", {}, () => open("stage"))}>
          确认
        </button>
        <button onClick={() => open("stage")}>再想想</button>
      </section>
    );
  return (
    <div className="rl-root">
      <fieldset className="rv-scene rl-scene" data-room-scene={p.room} data-inner={atSeat && !!seat?.inner} disabled={blocked}>
        <header className="rl-top">
          <h1>{atSeat ? (seat?.inner ? "雅间 · 内房" : "临窗雅间") : "青楼"}</h1>
          {!atSeat && (
            <>
              <button
                aria-pressed={area === "stage"}
                onClick={() => (stage === me ? open("work") : switchTo(stage || name))}
              >
                勾栏听曲
              </button>
              {chip("work", v?.member ? "今日迎客" : "投帖问契")}
              {chip("board", "花榜")}
              {chip("screen", "屏风")}
            </>
          )}
          {atSeat && !seat?.inner && <button onClick={() => move("hall")}>留席回花厅</button>}
          {area !== "stage" && <button onClick={() => open("stage")}>‹ {atSeat ? "回席" : "回曲台"}</button>}
          <button
            className="rl-sound"
            title="切换楼中配乐"
            onClick={() =>
              gameAudio.getBgmMuted()
                ? gameAudio.setBgmMuted(false)
                : gameAudio.playRain(gameAudio.getRainPaused() ? "hall" : "pause")
            }
          >
            ♫ {song}
          </button>
        </header>
        <div className="rl-stage-shell">
          {!(atSeat && seat?.inner) && <RainEdgeRail room={p.room} move={move} />}
          <main className="rl-main" key={area}>
            {empty ? <p>{p.roster.warning || "灯影渐亮，正在取花名册…"}</p> : content}
          </main>
        </div>
        {!atSeat && (
          <div className="rl-cast" aria-label="曲台花牌">
            {(area === "work" && guests.length ? guests : list).map((r: Row) => (
              <button
                key={r.name}
                aria-pressed={name === r.name}
                aria-label={"选中" + r.name}
                onClick={() => switchTo(r.name, guests.some((x) => x.name === r.name) ? "work" : "stage")}
              >
                {face(r.name)}
                <span>
                  <b>{r.name} · {ageMark(r.age)}</b>
                  <small>
                    {stage === r.name ? "正演" : r.art || "候席"} · {r.price || r.role}
                  </small>
                </span>
              </button>
            ))}
          </div>
        )}
        {status}
        <div className="rl-foot">
          <form
            className="rl-write"
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim()) return;
              if (atSeat) void act("talk", { text, name });
              else {
                (p.submit || p.draft)(text);
                say("");
              }
            }}
          >
            <input
              aria-label={atSeat ? (seat?.inner ? "内房私语" : "席间交谈") : "现场行动"}
              value={text}
              onChange={(e) => say(e.target.value)}
              maxLength={300}
              placeholder={atSeat ? "对" + name + "说些话…" : "想在花厅做什么，或与谁说话…"}
            />
            <button disabled={!text.trim()}>{atSeat ? "说给对方" : "推演 ›"}</button>
          </form>
          {chip("record", "记事")}
          <span className="rv-meta">体力 {v?.actor?.stamina ?? "—"}</span>
        </div>
        {nav}
      </fieldset>
    </div>
  );
}
