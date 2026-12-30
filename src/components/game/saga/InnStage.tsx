"use client";
/** 栖云酒楼。座次、留约和柜上生意全取本轮回包，切换焦点不推进时辰。 */
import { SectLand } from "./SectLand";
import { formatCalendarDay } from "@/core/game/world-clock";
import { useEffect, useRef, useState } from "react";
import type { publicVisit } from "@/core/game/night-story-server";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { fixedPortraitOf } from "@/core/game/portrait-library";
import { ageMark } from "./role-age";
import { innCard, roomName } from "@/core/game/inn-cast";
import {
  INN_STAGE_ROOMS,
  innGuestActs,
  innGuestQuote,
  innLastMemory,
  innRoomMeta,
  stageRoomId,
  wineLabel,
  type InnGuestCard,
} from "@/core/game/inn-scene";
import { activeGuest } from "./InnMenu";
import { BankCoffer } from "./BankCoffer";
import { CityCompany } from "./CityCompany";
import { PartyBar } from "./PartyBar";
import { ClosingBar } from "./ClosingBar";
import "./InnStage.css";

type Visit = ReturnType<typeof publicVisit>;
type Row = Record<string, any>;
type Act = (op: string, payload?: Record<string, unknown>) => void | Promise<void>;
type Area = "guest" | "wine" | "rooms" | "company" | "record";

export type InnStageProps = {
  x: Visit;
  sessionId: string;
  busy: boolean;
  selected: string;
  select: (name: string) => void;
  act: Act;
  talk: (name: string) => void;
  submit: (text: string) => void;
  enter: (venue: string, room?: string, zone?: string) => void;
  /** 打开自由推演（ScenePlayBar） */
  free?: (draft?: string, target?: string) => void;
  /** 打开角色交互窗 */
  onInteract?: (name: string) => void;
  /** 往事记录 */
  records?: () => void;
  wallet: { amount: number; currency?: string };
  /** 人物名 → 解析后的头像地址（取城镇 cards.avatarUrl） */
  avatars: Record<string, string>;
  /** 队伍总览（-party 与 buffs） */
  party?: string[];
  partyBuffs?: Array<{ id: string; label: string; uses: number }>;
  notice?: string;
  error?: string;
};

function Avatar({ name, src, portrait }: { name: string; src?: string; portrait?: string }) {
  const [failed, fail] = useState<string[]>([]);
  const url = [src, fixedPortraitOf(name), portrait, innCard(name)?.portrait].find(
    (value) => !!value && !failed.includes(value),
  );
  if (!url) return <span className="iv-initial" aria-hidden="true">{name.slice(0, 1)}</span>;
  return <img src={url} alt="" onError={() => fail(previous => [...previous, url])} />;
}

function ageOf(x: Visit, card: Row) {
  return x.watch?.ages?.[card.name] ?? card.age ?? innCard(card.name)?.age;
}

function profile(x: Visit, card: Row, src?: string) {
  const guest = innCard(card.name);
  const bio = card.bio || guest?.background;
  requestCharacterCard(card.name, {
    name: card.name, origin: "town-night", role: card.role || guest?.role,
    age: ageOf(x, card), portrait: src || fixedPortraitOf(card.name) || card.portrait || guest?.portrait,
    profile: bio, background: bio, innMemory: card.memory, innRelationship: card.relation,
  });
}

const seatCount = 6;
type CastProps = Pick<InnStageProps, "x" | "selected" | "select" | "talk" | "busy" | "avatars">;

function Seat({ p, guest, index, on, choose }: {
  p: CastProps; guest: Row; index: number; on: boolean; choose: () => void;
}) {
  const host = guest.name === "罗掌柜";
  const seat = host ? "柜前" : guest.room ? roomName(guest.room) + "客" : "散席";
  const signal = guest.sleeping ? "已睡" : guest.date === p.x.clock.day ? "等你赴约"
    : guest.work === "help" || guest.work === "sample" ? "等你查验"
    : guest.offer ? "朝你招手" : "";
  return (
    <button type="button" className="iv-seat" data-counter={host || undefined}
      aria-pressed={on} disabled={p.busy || !!p.x.watch.guard || p.x.watch.held} data-seat={index + 1}
      aria-label={`选中${guest.name} · ${ageMark(ageOf(p.x, guest))} · ${guest.role} · ${signal || guest.activity}`}
      onClick={choose}>
      <span className="iv-face"><Avatar name={guest.name} src={p.avatars[guest.name]} portrait={guest.portrait} /></span>
      <span className="iv-tag" data-signal={!!signal}>{signal || seat}</span>
      <span className="iv-plaque"><b>{guest.name}</b><small>{ageMark(ageOf(p.x, guest))}</small></span>
      <span className="iv-role">{guest.role}</span>
    </button>
  );
}

// 堂中先坐六人。人多才展开余席，避免同一人同时出现在三个列表。
export function InnCast(p: CastProps) {
  const cards = p.x.tavern?.cards.slice(seatCount);
  if (!cards?.length || p.x.entry.outside || p.x.v.room === "coffer") return null;
  const active = activeGuest(p);
  return (
    <aside className="iv-cast-aside" aria-label="邻桌">
      <h2>邻桌 · {cards.length} 人</h2>
      {cards.map((guest, i) =>
        <Seat key={guest.name} p={p} guest={guest} index={seatCount + i}
          on={active?.name === guest.name} choose={() => p.select(guest.name)} />
      )}
    </aside>
  );
}

export function InnStage(p: InnStageProps) {
  const x = p.x;
  const t = (x.tavern || null) as Row | null;
  const [area, pick] = useState<Area>("guest");
  const [line, write] = useState("");
  useEffect(() => {
    pick("guest");
    write("");
  }, [x.v.room, x.entry.outside, p.sessionId]);
  // 往来模式下换人沿用同一页，避免点第二个座位后丢掉同行、赠物等操作。
  useEffect(() => {
    pick(current => current === "company" ? current : "guest");
  }, [p.selected]);
  if (!t) return null;
  const T: Row = t;

  const entry = x.entry as Row;
  const roomId = stageRoomId(x.v.room);
  const meta = innRoomMeta(roomId);
  const unit = p.wallet.currency || "灵石";
  const cards: Row[] = (T.cards || []) as Row[];
  const active = activeGuest({ x, selected: p.selected }) as Row | undefined;
  const name = active?.name || "";
  const hall = !!T.hall;
  const atDoor = !!entry.outside;
  const ledger = useRef<HTMLDivElement>(null);
  const counter = useRef<HTMLDivElement>(null);
  const isCoffer = roomId === "coffer";
  const wine = Number(T.wine) || 0;
  const kit = Number((entry.n && entry.n.kit) || 0) || 0;
  const feedback = p.error || p.notice || "";
  const rest = 3 - x.v.step;
  const untilNight = (3 - x.clock.period) * 3 - x.v.step;
  const untilDawn = untilNight + 3;
  const closed = !!x.closed || !!x.vault?.closed;
  const invitations: Row[] = (T.invitations || []) as Row[];
  const appointments: Row[] = (T.appointments || []) as Row[];
  const invite = invitations.find(inv => inv.name === name);
  const overdue = !!name && x.v.stolen.includes("客房/" + name);
  const roomClue = name + " · " + (innCard(name)?.sample || "一封发黄的家书");
  const clueKnown = x.v.night.clues.includes(roomClue);
  const hasNews = !x.v.room && !!(x.city?.news.length || x.city?.find.length);
  const canCompany = !!x.city && !atDoor && !entry.infiltrated && !isCoffer &&
    !!(x.city.rows.length || p.partyBuffs?.length || hasNews);
  const inCompany = canCompany && area === "company";
  const backLabel = atDoor ? "回到" + meta.name + "门前"
    : isCoffer || !active ? "回到" + meta.name : "回到" + name;

  const act = (op: string, payload: Row = {}) => {
    if (p.busy) return;
    void p.act(op, payload);
  };
  const goRoom = (id: string) => {
    if (p.busy) return;
    p.enter("inn", id);
  };
  const open = (id: Area) => pick(area === id ? "guest" : id);

  const acts = active
    ? innGuestActs(active as InnGuestCard, {
        hall,
        infiltrated: !!entry.infiltrated,
        day: x.clock.day,
        canAct: (T.guests || []).includes(name),
      }).filter(a => {
        if (["rouse", "reveal", "studyRoom"].includes(a.op)) {
          return !hall && !entry.paid && entry.guest?.name === name && (a.op !== "studyRoom" || !clueKnown);
        }
        return !(a.op === "apologize" && overdue);
      })
    : [];
  const quote = active && !active.sleeping
    ? innGuestQuote(active as InnGuestCard).replace(/^“|”$/g, "") : "";
  const memory = active ? innLastMemory(active as InnGuestCard) : "";

  function waitForVisit() {
    pick("rooms");
    act("night");
  }

  /* ---------- 同席 ---------- */
  function guestSheet() {
    if (!active)
      return (
        <section className="iv-sheet iv-quiet">
          <h2 className="iv-title">{entry.paid ? "今夜已包下" + meta.name : meta.name}</h2>
          <p className="iv-lead">{meta.line}</p>
          {entry.paid && (
            <div className="iv-acts">
              <button
                type="button"
                className="iv-act"
                data-night="sleepInn"
                onClick={() => act("sleepInn")}
              >
                <b>一觉到天亮</b>
                <small>已包下这间客房 · 耗 {untilDawn} 行动</small>
              </button>
            </div>
          )}
          {!entry.paid && <p className="iv-note">屋里没人。回大堂看看别处。</p>}
        </section>
      );
    return (
      <section className="iv-sheet" aria-label={active.name}>
        <header className="iv-who">
          <button
            type="button"
            className="iv-art"
            aria-label={"查看" + name + "角色卡"}
            onClick={() => profile(x, active, p.avatars[name])}
          >
            <Avatar name={name} src={p.avatars[name]} portrait={active.portrait} />
            <span>角色卡</span>
          </button>
          <div className="iv-whotext">
            <small className="iv-kicker">
              {active.role}
              {active.relation ? " · " + active.relation : ""}
              {" · " + ageMark(ageOf(x, active))}
              {active.room ? " · " + roomName(active.room) : ""}
            </small>
            <h2>{name}</h2>
            <p className="iv-state">
              <i aria-hidden="true" />
              {active.activity}
              {active.offer ? " · 向你招手" : ""}
            </p>
            {quote && <p className="iv-quote">“{quote}”</p>}
            {active.sleeping && <p className="iv-note">灯芯已冷，屋里只听得见呼吸声。</p>}
            {overdue && active.trust < 0 && <p className="iv-note">先归还失物，再谈赔礼。</p>}
            {!hall && clueKnown && <p className="iv-note">已看过 · {roomClue}</p>}
          </div>
        </header>
        <div className="iv-acts">
          {!active.sleeping && (
            <button
              type="button"
              className="iv-act iv-key"
              data-inn="talk"
              onClick={() => p.talk(name)}
            >
              <b>与{name}交谈</b>
              <small>说一句，看对方怎么答</small>
            </button>
          )}
          {invite && hall && (
            <button type="button" className="iv-act iv-key" data-inn="goRoom"
              onClick={() => T.night ? goRoom(invite.room) : waitForVisit()}>
              <b>{T.night ? "赴约" : "等到夜里赴约"} · {roomName(invite.room)}</b>
              <small>{T.night ? "去门外叩门" : "耗 " + untilNight + " 行动 · 今夜留门"}</small>
            </button>
          )}
          {acts.map((a) => (
            <button
              key={a.op}
              type="button"
              className="iv-act"
              data-inn={a.op}
              onClick={() => act(a.op, { target: name })}
            >
              <b>{a.label}</b>
              <small>{a.op === "rouse" ? "轻叩床沿，等对方醒来" : a.hint}</small>
            </button>
          ))}
        </div>
        {memory && !feedback.includes(memory) && <p className="iv-memory">上回 · {memory}</p>}
      </section>
    );
  }

  /* ---------- 夜里的房门前 ---------- */
  function doorSheet() {
    const guestName = (entry.guest && entry.guest.name) || "";
    const canVisit = !!T.canVisit;
    return (
      <section className="iv-sheet iv-door" aria-label={meta.name + "门前"}>
        <header className="iv-who">
          {guestName && (
            <button
              type="button"
              className="iv-art"
              aria-label={"查看" + guestName + "角色卡"}
              onClick={() => profile(x, entry.guest, p.avatars[guestName])}
            >
              <Avatar name={guestName} src={p.avatars[guestName]} />
              <span>角色卡</span>
            </button>
          )}
          <div className="iv-whotext">
            <small className="iv-kicker">
              {meta.name}
              {entry.access ? " · " + entry.access : ""}
              {guestName && " · " + entry.guest.role + " · " + ageMark(ageOf(x, entry.guest))}
            </small>
            <h2>{guestName || meta.name}</h2>
            <p className="iv-state">
              <i aria-hidden="true" />
              {canVisit ? "留了门，里头亮着灯" : !guestName ? "门牌空着，尚无人入住"
                : T.night ? "门闩落着，屋里没有动静" : "门上挂着住客的名牌"}
            </p>
            {entry.gate && <p className="iv-note">{x.watch.doorReason ||
              "试锁还可尝试 " + entry.remaining + " 次，响动会惊动巡夜人"}</p>}
          </div>
        </header>
        <div className="iv-acts">
          {canVisit && guestName && (
            <button
              type="button"
              className="iv-act iv-key"
              data-inn="returnVisit"
              onClick={() => act("returnVisit", { target: guestName })}
            >
              <b>应约入内 · {guestName}</b>
              <small>对方今夜留了门</small>
            </button>
          )}
          {entry.gate && (
            <button
              type="button"
              className="iv-act"
              data-night="sneak" disabled={!!x.watch.doorReason}
              onClick={() => act("sneak")}
            >
              <b>潜入</b>
              <small>
                掷 20 面骰 ＋ 身法 {entry.skill} ＋ 气运 {entry.luck}
                {x.roomItems.includes("撬锁工具") && " ＋ 撬锁工具 2"}
                {x.roomItems.includes("夜路图") && " ＋ 夜路图 1"}
              </small>
            </button>
          )}
          {entry.gate && kit > 0 && (
            <button
              type="button"
              className="iv-act"
              data-night="sneakKit" disabled={!!x.watch.doorReason}
              onClick={() => act("sneakKit")}
            >
              <b>用夜行囊潜入</b>
              <small>＋4 点 · 余 {kit} 份</small>
            </button>
          )}
          {entry.type === "inn" && (
            <button
              type="button"
              className="iv-act"
              data-night="rent"
              onClick={() => act("rent")}
            >
              <b>租下这间客房 · 30 {unit}</b>
              <small>包到次日清晨 · 原客另住</small>
            </button>
          )}
          <button
            type="button"
            className="iv-act"
            data-night="knock"
            onClick={() => act("knock")}
          >
            <b>敲门拜访</b>
            <small>主人可能开门，也可能拒绝</small>
          </button>
          <button
            type="button"
            className="iv-act"
            data-night="observe"
            onClick={() => act("observe")}
          >
            <b>留意动静</b>
            <small>在门外听一听，再决定进不进</small>
          </button>
          {!T.night && invitations.some(inv => inv.room === roomId) && (
            <button type="button" className="iv-act iv-key" onClick={() => act("night")}>
              <b>等到夜里赴约</b><small>耗 {untilNight} 行动 · 今夜留门</small>
            </button>
          )}
        </div>
        {x.v.night?.lastRoll && !feedback.includes(x.v.night.lastRoll) &&
          <p className="iv-quote">{x.v.night.lastRoll}</p>}
      </section>
    );
  }

  /* ---------- 酒单 ---------- */
  function wineSheet() {
    return (
      <section className="iv-sheet" aria-label="栖云酒单">
        <header className="iv-sheet-head">
          <h2 className="iv-title">栖云酒单</h2>
          <button type="button" className="iv-back" aria-label={backLabel} onClick={() => pick("guest")}>
            ‹ {backLabel}
          </button>
        </header>
        <p className="iv-lead">
          此刻 · {wineLabel(wine)}
          <small>
            {wine
              ? "　夜里脚步发沉"
              : "　脚下稳当"}
          </small>
        </p>
        <div className="iv-acts">
          {wine < 5 && (
            <button
              type="button"
              className="iv-act"
              data-inn="drink"
              onClick={() => act("drink")}
            >
              <b>桂花酿 · 4 {unit}</b>
              <small>酒意 +1 · 耗 1 行动</small>
            </button>
          )}
          {wine > 0 && (
            <button
              type="button"
              className="iv-act"
              data-inn="sober"
              onClick={() => act("sober")}
            >
              <b>醒酒汤 · 2 {unit}</b>
              <small>压下三分酒意 · 耗 1 行动</small>
            </button>
          )}
        </div>
        {T.last && !feedback && <p className="iv-quote">{T.last}</p>}
        <p className="iv-note">最多酒意五层，睡到天亮自然醒酒。</p>
      </section>
    );
  }

  /* ---------- 留约与客房 ---------- */
  function roomsSheet() {
    return (
      <section className="iv-sheet" aria-label="留约与客房">
        <header className="iv-sheet-head">
          <h2 className="iv-title">留约与客房</h2>
          <button type="button" className="iv-back" aria-label={backLabel} onClick={() => pick("guest")}>
            ‹ {backLabel}
          </button>
        </header>
        {invitations.length > 0 ? (
          <div className="iv-acts">
            {!T.night && <button type="button" className="iv-act iv-key" data-night="night"
              onClick={() => act("night")}><b>等到夜里赴约</b><small>耗 {untilNight} 行动</small></button>}
            {invitations.map(inv => (
              <button key={inv.room} type="button" className="iv-act" data-inn="goRoom"
                onClick={() => goRoom(inv.room)}>
                <b>{T.night ? "赴约" : "去门前"} · {inv.name} · {roomName(inv.room)}</b>
                <small>{ageMark(ageOf(x, inv))} · {T.night ? "留了门，叩门应约" : "今夜留门"}</small>
              </button>
            ))}
          </div>
        ) : (
          <p className="iv-lead">
            眼下没人单独留约。<small>同席熟络些，或请一桌菜，才有人请你上楼。</small>
          </p>
        )}
        {appointments.length > 0 && (
          <>
            <h3 className="iv-sub">留约与同行 · {appointments.length}</h3>
            {appointments.map((c) => (
              <p key={c.name} className="iv-line-item">
                <b>{c.name} · {ageMark(ageOf(x, c))}</b>
                <span>
                  {c.day >= x.clock.day ? " " + formatCalendarDay(c.day) + " · 大堂相见" : ""}
                  {c.work === "help"
                    ? " · 待查验"
                    : c.work === "sample"
                      ? " · 待核对样本"
                      : ""}
                </span>
              </p>
            ))}
          </>
        )}

      </section>
    );
  }

  /* ---------- 往来（同席与结伴，复用 CityCompany） ---------- */
  function companySheet() {
    const row = x.city.rows.find(c => c.name === name)
      || x.city.rows.find(c => !c.sleeping && c.signal === "有事找你")
      || x.city.rows.find(c => !c.sleeping) || x.city.rows[0];
    return (
      <section className="iv-sheet iv-sheet-wide" aria-label="同席与结伴">
        <header className="iv-sheet-head">
          <h2 className="iv-title">{row
            ? row.name + " · " + ageMark(ageOf(x, row)) : "同席与结伴"}</h2>
          <button type="button" className="iv-back" aria-label={backLabel} onClick={() => pick("guest")}>
            ‹ {backLabel}
          </button>
        </header>
        <div className="iv-company">
          <PartyBar x={x} party={p.party || []} buffs={p.partyBuffs || []} busy={p.busy} act={p.act}/>
          <CityCompany
            sessionId={p.sessionId}
            select={p.select}
            x={x}
            selected={row?.name || ""}
            busy={p.busy}
            act={p.act}
            talk={p.talk}
          />
        </div>
      </section>
    );
  }

  /* ---------- 记事 ---------- */
  function recordSheet() {
    const v = x.v as Row;
    return (
      <section className="iv-sheet" aria-label="记事">
        <header className="iv-sheet-head">
          <h2 className="iv-title">记事</h2>
          <button type="button" className="iv-back" aria-label={backLabel} onClick={() => pick("guest")}>
            ‹ {backLabel}
          </button>
        </header>
        <p className="iv-lead">
          {x.time}
          <small>
            　·　钱囊 {p.wallet.amount} {unit}　·　酒意 {wineLabel(wine)}
          </small>
        </p>
        <div className="iv-acts">
          <button
            type="button"
            className="iv-act"
            data-op="wait"
            onClick={() => act("wait")}
          >
            <b>下一时段{x.clock.period === 3 ? " · 等到天亮" : x.clock.period === 2 ? " · 等到夜里" : ""}</b>
            <small>耗 {rest} 行动，时辰往前走一格</small>
          </button>
          {untilNight > rest && <button type="button" className="iv-act" data-night="night"
            onClick={() => act("night")}><b>等到夜里</b><small>耗 {untilNight} 行动</small></button>}
          {x.goal && (
            <button
              type="button"
              className="iv-act"
              onClick={() => p.enter(x.goal.venue, x.goal.room)}
            >
              <b>{x.goal.label}</b>
              <small>街面委托 · 前往{x.goal.name} ›</small>
            </button>
          )}
        </div>
        {x.clue && <p className="iv-note">{x.clue}</p>}
        {Array.isArray(v.trail) && v.trail.length > 0 && (
          <p className="iv-note">最近 · {v.trail[v.trail.length - 1]}</p>
        )}
        {(v.tokens?.length > 0 || x.roomItems?.length > 0) && (
          <p className="iv-note">
            {v.tokens?.length ? "见闻 · " + v.tokens.join("、") : ""}
            {v.tokens?.length && x.roomItems?.length ? "　" : ""}
            {x.roomItems?.length ? "随身 · " + x.roomItems.join("、") : ""}
          </p>
        )}
        {p.records && (
          <button type="button" className="iv-linkbtn" onClick={p.records}>
            往事记录 ›
          </button>
        )}
      </section>
    );
  }

  // 柜房沿用 BankCoffer 的存取规则，票据、失物和旧托管直接消费服务端返回的动作。
  function cofferSheet() {
    const site = x.site;
    const progress = site?.progress;
    const actionable = !closed && (x.choices.length || site?.links.length);
    return (
      <section className="iv-coffer" aria-label="柜房" data-ledger={!!actionable}>
        <div className="iv-counter" ref={counter}>
          {x.vault && <BankCoffer
            vault={x.vault} wallet={{ amount: p.wallet.amount, currency: unit }}
            time={x.time} busy={p.busy} act={p.act}
          />}
          {closed && <div className="iv-closed">
            <ClosingBar
              x={x}
              act={act}
              busy={p.busy}
              avatars={p.avatars}
              onInteract={p.onInteract}
              onFreePlay={p.free ? (draft, target) => p.free?.(draft, target) : undefined}
            />
            {!x.vault && <p>柜房落闩，天亮再来。</p>}
            <button type="button" data-night="dawn" onClick={() => act("dawn")}>
              等到开柜 · 耗 {untilDawn} 行动
            </button>
          </div>}
        </div>
        {!!actionable && <div className="iv-ledger" ref={ledger}>
          {!!x.choices.length && <section className="iv-jobs" aria-label="柜上杂事">
            <h3>柜上杂事</h3>
            {progress && <p className="iv-progress">
              <span>{progress.caption} {progress.done}/{progress.total}</span>
              <progress value={progress.done} max={progress.total || 1} />
            </p>}
            {x.choices.map(c => (
              <button key={c.id + "-" + c.target} type="button" data-op={c.id}
                onClick={() => act(c.id, { target: c.target })}>
                <b>{c.label}</b>
                <small>{[c.hint, c.cost ? "耗 " + c.cost + " 行动" : "不耗行动"].filter(Boolean).join(" · ")}</small>
              </button>
            ))}
          </section>}
          {!!site?.links.length && <section className="iv-jobs" aria-label="顺路可办">
            <h3>顺路可办</h3>
            {site.links.map(link => (
              <button key={link.code + link.item} type="button" disabled={link.shut}
                onClick={() => p.enter(link.venue, link.room, link.zone)}>
                <b>{link.place}{link.shut ? " · 已打烊" : " ›"}</b>
                <small>{link.held ? "携带" : "可取"}{link.item} · {link.label}
                  {link.need && "（需" + link.need + "）"}</small>
              </button>
            ))}
          </section>}
        </div>}
      </section>
    );
  }

  const body = area === "record" ? recordSheet()
    : atDoor ? doorSheet()
    : isCoffer ? cofferSheet()
    : area === "wine" && hall ? wineSheet()
    : area === "rooms" && hall ? roomsSheet()
    : inCompany ? companySheet()
    : guestSheet();
  const lobby = hall && !isCoffer && !atDoor;
  const seats = !atDoor && !isCoffer && (lobby || cards.length > 1);
  const seatLabel = lobby ? "堂中人物" : "房内人物";
  const canLeave = !atDoor && !entry.paid && (entry.infiltrated || entry.privateDoor && !entry.mine);
  return (
    <div className="iv-root" data-room={roomId} data-area={area} aria-busy={p.busy}>
      <fieldset className="iv-scene" disabled={p.busy || !!x.watch.guard || x.watch.held}>
        <div className="iv-canvas">
          <header className="iv-head">
            <div className="iv-sign">
              <i aria-hidden="true">{roomId === "lobby" ? "栖" : meta.name.slice(0, 1)}</i>
              <div>
                <h1>{meta.name}{atDoor && " · 门前"}</h1>
                <p>{entry.paid ? "已包下 · 住到次日清晨"
                  : entry.infiltrated ? "已潜入 · 留意门外的脚步"
                  : closed ? "今夜歇业 · 天亮开柜" : isCoffer ? x.time : meta.line}</p>
              </div>
            </div>
            {isCoffer && !closed && <div className="iv-counter-cast" aria-label="柜前人物">
              {cards.map(c => <button type="button" key={c.name}
                aria-label={"查看" + c.name + "角色卡"} onClick={() => profile(x, c, p.avatars[c.name])}>
                <Avatar name={c.name} src={p.avatars[c.name]} portrait={c.portrait} />
                <span>{c.name}<small>{ageMark(ageOf(x, c))}</small></span>
              </button>)}
            </div>}
            {(lobby || canCompany) && <div className="iv-points" role="group" aria-label="现场可选">
              {lobby && !x.closed && !x.entry.infiltrated && <SectLand sessionId={p.sessionId} town disabled={p.busy}/>}
              {lobby && <>
                <button type="button" aria-pressed={area === "wine"} onClick={() => open("wine")}>
                  <b>酒单</b><small>{wineLabel(wine)}</small>
                </button>
                <button type="button" aria-pressed={area === "rooms"} onClick={() => open("rooms")}>
                  <b>留约</b><small>{invitations.length ? invitations.length + " 间留门"
                    : appointments.length ? appointments.length + " 件待办" : "客房"}</small>
                </button>
              </>}
              {canCompany && <button type="button" aria-pressed={area === "company"}
                onClick={() => open("company")}><b>往来</b><small>结伴</small></button>}
            </div>}
          </header>
          {seats && cards.length > 0 && <div className="iv-seats" role="group" aria-label={seatLabel}>
            {cards.slice(0, seatCount).map((guest, index) =>
              <Seat key={guest.name} p={p} guest={guest} index={index}
                on={(area === "guest" || inCompany) && name === guest.name} choose={() => {
                  if (!inCompany || !x.city.rows.some(c => c.name === guest.name)) pick("guest");
                  p.select(guest.name);
                }} />
            )}
          </div>}
          <main className="iv-main" key={roomId + "-" + area + (area === "guest" ? name : "")}>
            {body}
          </main>
        </div>
        <div className="iv-dock">
          {(feedback || p.busy) && <div className={"iv-line" + (p.error ? " bad" : "")}
            role={p.error ? "alert" : "status"}>
            {p.busy ? "稍候，楼里正有动静……" : feedback}
          </div>}
          <div className="iv-foot">
            <div className="iv-chips" role="group" aria-label="现场动作">
              {isCoffer && !closed && (x.choices.length>0 || !!x.site?.links.length) && <>
                <button className="iv-jump" type="button" onClick={()=>counter.current?.scrollIntoView({block:"start"})}>存取账</button>
                <button className="iv-jump" type="button" onClick={()=>ledger.current?.scrollIntoView({block:"start"})}>柜上杂事 · {x.choices.length}</button>
              </>}
              {!atDoor && !isCoffer && <button type="button" data-night="observe"
                onClick={() => act("observe")}>留意动静</button>}
              {lobby && kit < 5 && <button type="button" data-night="buyKit"
                onClick={() => act("buyKit")}>购夜行囊 · 12 {unit}{kit > 0 && "（余" + kit + "）"}</button>}
              {canLeave && <button type="button" data-night="withdraw"
                onClick={() => act("withdraw")}>退回门外</button>}
              {entry.paid && (!!active || area !== "guest") &&
                <button type="button" data-night="sleepInn" onClick={() => act("sleepInn")}>
                  一觉到天亮 · 耗 {untilDawn} 行动
                </button>}
              <button type="button" aria-pressed={area === "record"}
                onClick={() => open("record")}>记事</button>
            </div>
            <form className="iv-write" onSubmit={e => {
              e.preventDefault();
              const text = line.trim();
              if (!text || p.busy) return;
              p.submit(text);
              write("");
            }}>
              <input value={line} onChange={e => write(e.target.value)}
                maxLength={600} aria-label="现场行动"
                placeholder={"在" + meta.name + (atDoor ? "门前" : "") + "，想说什么、做什么？"} />
              <button type="submit" disabled={!line.trim() || p.busy}>推演 ›</button>
            </form>
            {p.free && <button type="button" className="iv-tab" onClick={() => p.free?.()}>自由推演</button>}
          </div>
          <nav className="iv-rooms" aria-label="酒楼去处">
            {INN_STAGE_ROOMS.map(r => {
              const here = roomId === r.id;
              const rented = x.v.inn.rentals.includes(r.id);
              const reserved = invitations.find(inv => inv.room === r.id);
              return <button key={r.id} type="button" aria-current={here ? "page" : undefined}
                disabled={here} onClick={() => goRoom(r.id)}>
                <b>{r.name}</b>
                <small>{here ? atDoor ? "门前" : "此处" : rented ? "已包下"
                  : reserved ? reserved.name + "留门"
                  : r.id === "coffer" ? T.night ? "已落闩" : "存取 · 票据"
                  : r.id === "lobby" ? "酒食 · 留约" : r.hint}</small>
              </button>;
            })}
          </nav>
        </div>
      </fieldset>
    </div>
  );
}
