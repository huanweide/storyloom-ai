import { formatCalendarDay } from "@/core/game/world-clock";
import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import type { publicVisit } from "@/core/game/night-story-server";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { CityPactButton } from "./CityPactButton";
import { ageMark } from "./role-age";
import { SleepRoomStage } from "./SleepRoomStage";
import type { SleepSceneView } from "@/core/game/sleep-scene";
import "./NightPanel.css";

type Visit = ReturnType<typeof publicVisit>;
type Props = {
  x: Visit;
  sessionId?: string;
  act: (op: string, args?: Record<string, unknown>) => void;
  busy: boolean;
  currency?: string;
  wallet?: number;
  avatars?: Record<string, string>;
};
const doorSigns: Record<string, [string, string]> = {
  willow: ["铃", "柳巷小院"],
  bridge: ["灯", "石桥旧屋"],
  mill: ["磨", "水磨人家"],
};

// 沿用同一户的既有布景。门外只给街景，不提前泄露屋内人物。

export function nightPicture(x?: Visit) {
  if (!x) return "";
  const { v, entry: e } = x;
  const id =
    v.venue === "manor"
      ? e.outside
        ? "manor"
        : "hall"
      : v.venue === "inn" && e.outside && !e.type
        ? "street"
        : v.venue === "inn"
          ? e.type === "inn" && !e.outside
            ? "guest"
            : "inn"
          : v.venue === "homes" && v.room && !e.outside
            ? (v.room === "bridge") !== !!v.night.skin
              ? "house1"
              : "house2"
            : e.outside || v.venue === "homes"
              ? "street"
              : "";
  return id ? "/weaver/ward/night/" + id + ".webp" : "";
}

function publicAge(x: Visit, name: string) {
  return x.watch.ages?.[name] ?? x.residents?.find(c => c.name === name)?.age;
}

function NightGuest({ x, name, avatar }: { x: Visit; name: string; avatar?:string }) {
  const manor = x.residents?.find(c => c.name === name);
  const city = x.city.rows.find(c => c.name === name);
  const [failed, setFailed] = useState("");
  const portrait = avatar || city?.portrait || manor?.portrait;
  const age = publicAge(x, name);
  const guard = x.watch.patrol.includes(name);
  const role = guard ? "巡卫" : manor?.role || city?.role || (x.entry.guest.name === name ? "住户" : "来客");
  return (
    <button
      type="button"
      className="nv-guest"
      data-guest={name}
      onClick={() => requestCharacterCard(name, {
        ...manor, name, age, role, portrait, profile: manor?.bio, origin: manor ? "town-night" : undefined,
      })}
    >
      {portrait && failed !== portrait
        ? <img src={portrait} alt="" onError={() => setFailed(portrait)} />
        : <i aria-hidden="true">{name.slice(0, 1)}</i>}
      <span><b>{name}</b>　{ageMark(age)}
        <small>{role} · {x.sleeping.includes(name) ? "已歇下" : guard ? "巡夜" : city?.activity || "在场"}</small>
      </span>
    </button>
  );
}

export function NightSequence({ x, act, busy, sessionId, avatars }: Props) {
  const s = x.v.night.scene;
  if (!s || x.watch.guard || x.watch.held) return null;
  const meeting = s.seed === "cityTalk";
  const ended = meeting && !s.choices.length;
  const current = meeting && !!s.guest && x.people.includes(s.guest);
  const canContinue = !meeting || (!ended && current && !x.sleeping.includes(s.guest) && !x.entry.outside && !x.entry.infiltrated);
  return (
    <section className="fv-night nv-scenes" aria-label={meeting ? "交谈" : "现场见闻"} aria-busy={busy}>
      <div className="nv-lead">
        {current && <NightGuest name={s.guest} x={x} avatar={avatars?.[s.guest]} />}
        <div>
          <div className="fv-path">{x.place}　/　{meeting ? "交谈" : "见闻"} {s.step}　·　{x.time}</div>
          <h2>{s.title}</h2>
        </div>
      </div>
      {s.history.length > 1 && (
        <details>
          <summary>回顾前情</summary>
          {s.history.slice(0, -1).map((text, i) => <p key={i}>{text}</p>)}
        </details>
      )}
      <div key={"lines-"+s.step} aria-live="polite" className="nv-lines">
        <p>{s.text}</p>
        {meeting && s.proposal && <p>待双方确认 · {s.proposal}</p>}
        {s.clue && <strong>已记入见闻簿 · {s.clue}</strong>}
      </div>
      {canContinue && <form className="inn-improvise nv-input" key={s.step}
        onSubmit={event => {
          event.preventDefault();
          const custom = String(new FormData(event.currentTarget).get("intent") || "").trim();
          if (custom && !busy) act(meeting ? "cityImprovise" : "improvise", { custom });
        }}>
        <input name="intent" aria-label="自定行动" maxLength={280} required disabled={busy}
          placeholder={meeting ? "想和对方说什么？" : "换个做法，写下你想说的话或动作…"} />
        <button type="submit" disabled={busy}>{meeting ? "开口" : "行动"}</button>
      </form>}
      <fieldset disabled={busy}>
        {canContinue && s.choices.map((c,i) => <button type="button" key={i} data-branch={i}
          onClick={() => act(meeting ? "cityNext" : "followScene", { index: i })}>
          <em>{i + 1}</em>{c}
        </button>)}
        {!meeting && <button type="button" data-night="listen" onClick={() => act("listen")}>继续偷听</button>}
        {!canContinue && <span>时辰已变，谈话暂歇。</span>}
        {meeting && canContinue && sessionId && <CityPactButton
          sessionId={sessionId} revision={x.v.revision} name={s.guest} text={s.proposal || ""}/>}
        <button type="button" data-night="endScene" onClick={() => act("endScene")}>
          {meeting ? "暂别 · 留在此处" : "结束观察 · 留在此处"}
        </button>
      </fieldset>
    </section>
  );
}

function RollReceipt({ text }: { text: string }) {
  if (!text) return null;
  const die = text.match(/^骰点\s*(\d+)/)?.[1];
  const [description, ...tail] = text.split(" · ");
  return <div role="status" className="nv-roll" aria-label="上次掷骰结果">
    {die && <span className="nv-die" aria-hidden="true">{die}</span>}
    <span><b>上次掷骰{tail.length ? " · " + tail.join(" · ") : ""}</b>
      <small>{description}</small></span>
  </div>;
}

function Deed({ x, act, busy, currency = "灵石", wallet }: Props) {
  const e = x.entry;
  const m = e.estate;
  const [recipient, choose] = useState("");
  const [seal, sign] = useState("");
  const valid = e.giftCandidates.includes(recipient) && !!recipient;
  const short = wallet != null && wallet < e.price;
  if (!e.mine && !m.canBuy && !m.deed && m.status !== "vacant") return null;
  return <section className="nv-deed" aria-label="宅契">
    <div className="nv-title"><b>宅契</b><span>
      {e.mine ? "归你所有" : m.deed ? "已过户" : m.canBuy && m.buyUntil != null ? formatCalendarDay(m.buyUntil) + " 截止" : "等待下一任宅主"}
    </span></div>
    {m.canBuy && (seal === "buy" ? <div className="nv-inline">
      <button type="button" disabled={busy || short} data-night="deedBuy"
        onClick={() => { sign(""); act("deedBuy"); }}>立契 · 支付 {e.price} {currency}</button>
      <button type="button" onClick={() => sign("")}>暂缓</button>
    </div> : <button type="button" disabled={busy || short} onClick={() => sign("buy")}>
      购入宅邸 · {e.price} {currency}{short && " · 钱囊不足"}
    </button>)}
    {e.mine && e.giftCandidates.length>0 && <div className="nv-inline">
      <select aria-label="受赠人" value={valid ? recipient : ""} disabled={busy}
        onChange={e => { choose(e.target.value); sign(""); }}>
        <option value="">选一位受赠人</option>
        {e.giftCandidates.map(n => <option key={n} value={n}>{n} · {ageMark(publicAge(x,n))}</option>)}
      </select>
      {valid && seal === "gift" ? <>
        <strong>交契后宅邸归{recipient}，你将失去所有权。</strong>
        <button type="button" data-night="deedGift" disabled={busy}
          onClick={() => { sign(""); act("deedGift",{target:recipient}); }}>交契给{recipient}</button>
        <button type="button" onClick={() => sign("")}>取消</button>
      </> : <button type="button" disabled={busy||!valid} onClick={() => sign("gift")}>赠送地契</button>}
    </div>}
  </section>;
}


// 复用主场景中央的站位。独立载入或旧版外壳没有站位时，仍可在原地操作。
function VisitCast({ x, act, busy, avatars, canKnock, here }: Props & {canKnock: boolean; here: string[]}) {
  const [area, attach] = useState<HTMLElement | null>(null);
  const mount = useCallback((node:HTMLDivElement | null) => {
    const space = node?.closest(".town-stage")?.querySelector<HTMLElement>(".stage-space");
    attach(space || null);
  }, []);
  const actors = [...new Set(x.people)].filter(name=>name && name !== x.city.me &&
    (!x.entry.outside || (!x.entry.occupants.includes(name) && x.entry.guest.name !== name)));
  if (!actors.length && !canKnock) return null;
  const buttons = <ul className={area ? "nv-cast" : "nv-here"} aria-label="此处人事">
    {canKnock && <li key="door" className="nv-door">
      <button type="button" data-night="knock" disabled={busy} onClick={() => act("knock")}>
        <svg aria-hidden="true" viewBox="0 0 90 96" width="82" height="88" fill="none">
          <path d="M45 3 68 11 77 34 68 57 45 65 22 57 13 34 22 11Z" fill="#643629" stroke="#ebc98a" strokeWidth="3"/>
          <path d="M45 10 62 17 70 34 62 51 45 58 28 51 20 34 28 17Z" fill="#2c2520" stroke="#c39358" strokeWidth="2"/>
          <circle cx="45" cy="34" r="15" fill="#875730" stroke="#ecceb0" strokeWidth="2"/>
          <g className="nv-ring">
            <circle cx="45" cy="63" r="24" stroke="#43301a" strokeWidth="11"/>
            <circle cx="45" cy="63" r="24" stroke="#d19c59" strokeWidth="7"/>
            <path d="M23 72A24 24 0 0 0 67 72" stroke="#ffdf9f" strokeWidth="3" strokeLinecap="round"/>
          </g>
          <path d="M39 30h12v15H39z" fill="#f4d4a1" stroke="#845331" strokeWidth="2"/>
        </svg>
        <b>敲门拜访</b><small>等主人应门</small>
      </button>
    </li>}
    {actors.map(name => <li key={"person-" + name}>
      <NightGuest x={x} name={name} avatar={avatars?.[name]} />
      {!x.entry.infiltrated && here.includes(name) && !x.sleeping.includes(name) &&
        <button type="button" data-night="cityTalk" disabled={busy} aria-label={"同" + name + "交谈"}
          onClick={() => act("cityTalk", { target:name })}>交谈</button>}
    </li>)}
  </ul>;
  return <div ref={mount} className="nv-mount">{area ? createPortal(buttons,area) : buttons}</div>;
}


function Threshold({ x, busy, act }: Props) {
  const { entry: e, v, watch } = x;
  const kit = v.night.kit;
  const bonus = (x.roomItems.includes("撬锁工具") ? 2 : 0) + (x.roomItems.includes("夜路图") ? 1 : 0);
  // 老接口只返回末 50 种物品。缺席不代表未持有，不能据此拦截玩家。
  const incomplete = x.roomItems.length >= 50 && bonus < 3;
  // 判定完全内置，前端不露出难度点数、二十面骰或行动消耗说明。
  const reason = watch.doorReason || (e.remaining === 0 ? "今日机会已尽" : "");
  const roll = (useKit: boolean) => {
    const goal = Math.max(2, e.dc - e.skill - e.luck - bonus - (useKit ? 4 : 0));
    const op = useKit ? "sneakKit" : "sneak";
    return <button
      type="button"
      className={useKit ? "nv-btn-accent" : "nv-btn-primary"}
      data-night={op}
      title={reason || (useKit ? `余 ${kit} 份` : `今日余 ${e.remaining} 次`)}
      disabled={busy || !!reason || (!incomplete && goal > 20)}
      onClick={() => act(op)}
    >
      {useKit ? "用夜行囊潜入" : "潜入"}
    </button>;
  };
  return <div className="nv-threshold">
    {roll(false)}
    {kit > 0 && roll(true)}
    {reason
      ? <span role="status" className="nv-caution">{reason}</span>
      : <span className="nv-rem">余 {e.remaining} 次</span>}
  </div>;
}

export function NightActions(props: Props) {
  const { x, act, busy, wallet, currency="灵石" } = props;
  const { v, entry: e, watch } = x;
  const n = v.night;
  const manor = v.venue === "manor";
  const homes = v.venue === "homes";
  const sign = homes && v.room ? doorSigns[v.room] : undefined;
  const gate = e.outside && e.gate;
  const street = homes && !v.room;
  const household = manor ? e.occupants : homes && !street ? [e.guest.name] : [];
  const here = e.outside ? [] : x.people.filter(name => household.includes(name));
  const awake = here.filter(name => !x.sleeping.includes(name));
  const label = manor && e.outside ? "裴宅大门" : sign?.[1] || x.doors.find(d => d.id === v.room)?.name || x.place;
  const action = (op:string,title:string,hint?:string,disabled=false) =>
    <button type="button" data-night={op} disabled={busy || disabled} onClick={() => act(op)}>
      {title}{hint && <small>{hint}</small>}
    </button>;
  const receipt = n.lastRoll && <RollReceipt text={n.lastRoll} key={n.lastRoll + e.tries}/>;
  if (watch.held) return null;
  if (watch.guard) return <section className="nv-porch nv-held">{receipt}
    {(manor || homes) && <VisitCast {...props} canKnock={false} here={[]}/>}
  </section>;
  if (n.scene) return null;
  const kitFull = n.kit >= 5;
  const kitShort = wallet != null && wallet < 12;
  const rentShort = wallet != null && wallet < 30;
  const canKnock = gate && e.privateDoor && !e.paid && (!manor || e.occupants.length > 0);
  const canExit = !e.outside && (e.infiltrated || (e.privateDoor && !e.mine && !e.paid));
  const scoped = manor || homes || e.outside || e.privateDoor || e.infiltrated;
  const crime = (x as any).crime as {
    masked?: boolean;
    hasMask?: boolean;
    hasSedative?: boolean;
    rumorAlert?: number;
    hotRumors?: Array<{ id: string; headline: string; reach: string; heat: number; credibility: number; linkedToPlayer: boolean }>;
    chatter?: string[];
    target?: { name: string; role: string; gender: string; adult: boolean; married: boolean; temper: string; sleeping: boolean; sedated: boolean } | null;
  } | undefined;
  const sleepScene = (x as any).sleepScene as SleepSceneView | undefined;
  const [markOpen, setMarkOpen] = useState(false);
  const [markAlias, setMarkAlias] = useState("采花大盗");
  const [markMsg, setMarkMsg] = useState("");
  const [negOpen, setNegOpen] = useState(false);
  const [negText, setNegText] = useState("");
  const closingStayRaw = (v as { closingStay?: { venue?: string; day?: number; period?: number; host?: string; reply?: string } }).closingStay;
  const stayedTonight = Boolean(
    closingStayRaw &&
    closingStayRaw.venue === v.venue &&
    closingStayRaw.day === x.clock.day &&
    closingStayRaw.period === x.clock.period,
  );
  const closingHost =
    (closingStayRaw?.host && stayedTonight ? closingStayRaw.host : "") ||
    (v.venue === "brothel" ? "九娘" : v.venue === "inn" ? "掌柜" : v.venue === "workshop" ? "东家" : "值守伙计");
  const target = crime?.target || null;
  const canNightCrime = Boolean((e.infiltrated || (e.privateDoor && !e.outside && !e.paid && !e.mine)) && target);

  return <section className={"nv-porch" + (scoped ? " nv-home" : "")}
    aria-label={scoped ? "到访" + label : "现场见闻"} aria-busy={busy}>
    {scoped && <header className="nv-sign">
      <i aria-hidden="true">{sign?.[0] || (manor ? "裴" : street ? "巷" : e.type === "inn" ? "宿" : "夜")}</i>
      <div><h3>{label}</h3>
        <small>{e.access}{!e.outside && e.privateDoor && here.length > 0 && " · " + here.length + " 人在此"}
          {watch.noise > 0 && " · 动静 " + watch.noise}
          {crime?.masked ? " · 已蒙面" : ""}</small></div>
    </header>}
    {receipt}
    {x.closed && !e.infiltrated && !e.paid && (
      <div className="nv-closing-bar" role="region" aria-label="打烊商量">
        {stayedTonight ? (
          <div className="nv-closing-ok">
            <b>{closingHost}已应允你今夜暂留</b>
            {closingStayRaw?.reply && <small>「{closingStayRaw.reply}」</small>}
          </div>
        ) : (
          <>
            <p className="nv-closing-say">
              <b>{closingHost}</b>：「夜深打烊了，客官请回吧。」
            </p>
            <div className="nv-inline">
              <button
                type="button"
                data-night="closing-leave"
                disabled={busy}
                onClick={() => act("enter", { venue: "market", room: "" })}
              >
                起身离开
              </button>
              <button
                type="button"
                className="nv-btn-primary"
                data-night="closing-open"
                disabled={busy}
                aria-expanded={negOpen}
                onClick={() => setNegOpen((o) => !o)}
              >
                等等，我有个商量
              </button>
            </div>
            {negOpen && (
              <form
                className="nv-closing-form"
                onSubmit={(ev) => {
                  ev.preventDefault();
                  if (!negText.trim() || busy) return;
                  act("closing_negotiate", { text: negText.trim(), acceptCost: true });
                }}
              >
                <input
                  value={negText}
                  maxLength={400}
                  disabled={busy}
                  aria-label="商量留宿的话"
                  placeholder="说说你的理由、带来的东西或条件…"
                  onChange={(ev) => setNegText(ev.target.value)}
                />
                <button type="submit" className="nv-btn-primary" disabled={busy || !negText.trim()}>
                  递话商量
                </button>
              </form>
            )}
          </>
        )}
      </div>
    )}
    {sleepScene?.active && (
      <SleepRoomStage
        scene={sleepScene}
        busy={busy}
        compact
        onInspectActor={(name) => requestCharacterCard(name)}
        onStealGuardKey={() => act("nightStealGuard")}
      />
    )}
    {(manor || homes) && <VisitCast {...props} canKnock={canKnock} here={here}/>}
    {busy && <p role="status">正在留意周围的动静…</p>}
    <div className="nv-layout">
      <div className="nv-inline">
        {canExit && action("withdraw","退回门外")}
        {!manor && !homes && canKnock && action("knock","敲门拜访")}
        {e.outside && !e.gate && !x.closed && action("cross","进门")}
        {action("observe", v.venue==="palace"?"听动静":"观察", v.venue==="palace"?"留心近处见闻":scoped && sign && e.outside ? x.roomHint : undefined)}
        {manor && !e.infiltrated && awake.length > 0 && action("talkHouse","问起往事")}
        {homes && action("findHome",street ? "寻访民居" : "沿巷换一家")}
        {v.venue === "inn" && !e.outside && (!v.room || v.room === "lobby") &&
          action("buyKit","购买夜行囊",kitFull ? "已带满" : kitShort ? "钱囊不足" : "12 " + currency,kitFull || kitShort)}
        {e.type === "inn" && e.outside &&
          action("rent","租下客房",rentShort ? "钱囊不足" : "30 " + currency,rentShort)}
        {e.paid && action("sleepInn","一觉到天亮")}
        {sleepScene?.canStealGuardKey && (
          <button type="button" data-night="nightStealGuard" disabled={busy} onClick={() => act("nightStealGuard")}>
            趁打盹摸钥匙
          </button>
        )}
        {(scoped || crime?.hasMask || crime?.masked) && (
          <button
            type="button"
            data-night="nightMask"
            className={crime?.masked ? "nv-mask-on" : ""}
            title={crime?.masked ? "隐匿真容中" : crime?.hasMask ? "覆面防识破" : "可在黑市购置面具"}
            disabled={busy || (!crime?.masked && !crime?.hasMask)}
            onClick={() => act("nightMask", { masked: !crime?.masked })}
          >
            {crime?.masked ? "摘下面具" : "戴上面具"}
          </button>
        )}
        {gate && <Threshold {...props} />}
      </div>
    </div>
    {canNightCrime && target && (
      <div className="nv-crime-bar" aria-label="夜行操作">
        <div className="nv-title">
          <b>暗夜行动 · {target.name}（{target.sedated ? "已迷睡" : target.sleeping ? "熟睡中" : "清醒"}）</b>
          <span>{crime?.masked ? "已蒙面" : "未蒙面 · 失手会露脸"}</span>
        </div>
        <div className="nv-inline">
          <button type="button" data-night="nightSteal" disabled={busy} onClick={() => act("nightSteal", { target: target.name })}>
            摸索偷窃
          </button>
          <button
            type="button"
            data-night="nightSedate"
            disabled={busy || !crime?.hasSedative || target.sedated}
            onClick={() => act("nightSedate", { target: target.name })}
          >
            迷香催眠
            <small>{target.sedated ? "已迷睡" : crime?.hasSedative ? "耗迷香/配好的药" : "需备迷香或配好的药"}</small>
          </button>
          {target.adult && (
            <>
              <button type="button" data-night="nightPluck-tease" disabled={busy} onClick={() => act("nightPluck", { target: target.name, mode: "tease" })}>
                趁睡轻挑
                <small>得信物或生暗夜情愫</small>
              </button>
              <button type="button" data-night="nightPluck-bold" disabled={busy} onClick={() => act("nightPluck", { target: target.name, mode: "bold" })}>
                大胆采花
                <small>高风险 · 发酵采花传闻</small>
              </button>
            </>
          )}
          <button type="button" data-night="nightRummage" disabled={busy} onClick={() => act("nightRummage", { target: target.name })}>
            翻查私密
            <small>寻把柄/书信供公堂与游说</small>
          </button>
          <button type="button" data-night="nightMarkToggle" disabled={busy} onClick={() => setMarkOpen((o) => !o)}>
            {markOpen ? "收起留字" : "留字造势"}
            <small>署名留话 · 炒热名号或嫁祸</small>
          </button>
        </div>
        {markOpen && (
          <form
            className="nv-mark-form"
            onSubmit={(ev) => {
              ev.preventDefault();
              if (busy) return;
              act("nightMark", { alias: markAlias.trim() || "采花大盗", message: markMsg.trim() });
              setMarkMsg("");
              setMarkOpen(false);
            }}
          >
            <input aria-label="留字署名" value={markAlias} onChange={(ev) => setMarkAlias(ev.target.value)} maxLength={20} placeholder="署名（如 采花大盗 / 炸天帮）" />
            <input aria-label="留字内容" value={markMsg} onChange={(ev) => setMarkMsg(ev.target.value)} maxLength={80} placeholder="留话（可选）" />
            <button type="submit" disabled={busy}>留下字条</button>
          </form>
        )}
      </div>
    )}
    {manor && <Deed {...props}/>}
    {scoped && crime?.hotRumors && crime.hotRumors.length > 0 && (
      <details className="nv-archive nv-rumors">
        <summary>坊间风声 · {crime.hotRumors.length} 条{crime.rumorAlert ? `（夜锁戒备 +${crime.rumorAlert}）` : ""}</summary>
        {crime.hotRumors.slice(0, 3).map((r) => (
          <p key={r.id}>
            <b>{r.headline}</b>（热度 {r.heat} · 可信 {r.credibility}{r.linkedToPlayer ? " · 已牵连你" : " · 未露真名"}）
          </p>
        ))}
        {crime.chatter?.slice(-2).map((line, idx) => <p key={idx} className="nv-chatter-line">{line}</p>)}
      </details>
    )}
    {n.clues.length > 0 && <details className="nv-archive">
      <summary>见闻簿 · {n.clues.length} 条</summary>
      {[...n.clues].reverse().map((line,i) => <p key={i}>{line}</p>)}
    </details>}
  </section>;
}
