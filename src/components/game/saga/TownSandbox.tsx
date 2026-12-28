"use client";

/**
 * TownSandbox —— 城镇主界面（v3.104.0 · 可点性/延展性重做）
 *
 * 设计要点：
 *   - 每个按钮都挂在一张显式动作表（VENUE_ACTIONS）上：go=换场地、open=开铺面/面板、fill=填话推演；
 *     新增场地 = district 名录加一条 + 这里加一组动作，不用再改 switchVenue 白名单。
 *   - 动作执行一定给可见回执（notice）：切换场地、打开面板、填入话框都有提示，不存在点了没动静的按钮。
 *   - 新增「庭院」：暗牢上方的掩身之所（CourtyardPanel）。
 *   - 新增「听雨楼」：街尾红灯青楼（BrothelPanel · 听雨楼 M1 骨架，可进可出、九区可走）。
 *   - 顶栏快捷槽与原版铺面 / 告示 / 擂台 / 暗牢 / 幽阁 / 黑市 全部可点。
 */
import "@/styles/town-sandbox.css";
import "@/styles/town-visit.css";
import {CityCompany} from "./CityCompany";
import {TownResidents} from "./TownResidents";
import type { publicVisit } from "@/core/game/night-story-server";
import {InnMenu,InnTables} from "./InnMenu";
import {NightActions,NightSequence,nightPicture} from "./NightPanel";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  listDistrictBuildings,
  type DistrictBuildingId,
} from "@/core/game/district";
import { notifyLedgerChanged, onLedgerChanged } from "@/core/game/ledger-bus";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { TownStillLife } from "./TownStillLife";
import roomPaintings from "./room-paintings.json";
import { wardImage, type WardLight } from "./ward-art";
import { TownMarketDrawer } from "./TownMarketDrawer";
import { TaskPanel } from "./TaskPanel";
import { ArenaDrawer } from "./ArenaDrawer";
import { DungeonPanel } from "./DungeonPanel";
import { CourtyardPanel } from "./CourtyardPanel";
import { BrothelPanel } from "./BrothelPanel";
import { TownLifePanel } from "./TownLifePanel";
import { ScenePlayBar } from "./ScenePlayBar";

interface TownCard {
  name: string;
  isSelf: boolean;
  title: string;
  role: string;
  faction?: string;
  gender: "female" | "male";
  bio: string;
  townVenue?: string;
  isTownNpc: boolean;
  forSale: boolean;
  slavePrice?: number;
  arenaRank?: string;
  imprisoned: boolean;
  dead: boolean;
  axes: { affection: number; trust: number; desire: number; fear: number };
  avatarUrl: string;
}

interface TownLogItem {
  id: string;
  venue: string;
  round: number;
  actor: string;
  target: string;
  summary: string;
  visibility: "secret" | "witnessed" | "public";
  at: string;
}

interface TownData {
  visit: ReturnType<typeof publicVisit>;
  sagaId: string;
  me: string;
  round: number;
  currentPlace: string;
  presentNames: string[];
  journey: {
    from: string;
    to: string;
    totalLegs: number;
    remainingLegs: number;
    legIndex: number;
    phrase: string;
  } | null;
  wallet: { amount: number; currency: string };
  attitude: {
    enforcementAttention: number;
    levelLabel: string;
    fearSpread: number;
  };
  prisonerCount: number;
  prisonerNames: string[];
  cards: TownCard[];
  capsules: TownLogItem[];
  partyMembers?: string[];
  partyBuffs?: Array<{ id: string; label: string; uses: number }>;
  meStatus?: {
    tags: string[];
    stats: { corruption: number; sexPartners: number; exposureCount: number };
    nude: boolean;
    gagged: boolean;
    spreader: boolean;
    clothing?: string[];
    restraints?: string[];
    hp?: number | null;
    spirit?: number | null;
    mood?: string;
  };
  meRepute?: {
    fame: number;
    fameTier: string;
    corruption: number;
    corruptionTier: string;
  };
}

function TownCardButton({ card }: { card: TownCard }) {
  const label = `查看${card.name}的角色卡`;
  return (
    <button type="button" className="ts-mini-av" aria-label={label} title={label}
      style={{ width: 40, height: 40, padding: 0, cursor: "pointer" }}
      onClick={() => requestCharacterCard(card.name, {
        name: card.name, role: card.role, title: card.title, background: card.bio, gender: card.gender,
      })}>
      <AvatarImg url={card.avatarUrl} name={card.name} />
    </button>
  );
}

function AvatarImg({ url, name }: { url: string; name: string }) {
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setBad(false);
  }, [url]);
  return (
    <>
      <span>{(name || "?").slice(0, 1)}</span>
      {!bad && url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={name} onError={() => setBad(true)} />
      )}
    </>
  );
}

import {
  API_VENUE_MAP,
  MARKET_TABS,
  VENUE_ACTIONS,
  resolveTownAction,
  type MarketTab,
  type TownAction,
  type TownActionTarget,
  type TownPanelId,
  type TownVenueId,
} from "@/core/game/town-actions";

export type {
  MarketTab,
  TownAction,
  TownPanelId,
  TownActionTarget,
  TownVenueId,
} from "@/core/game/town-actions";

export function TownSandbox({
  sessionId,
  initialVenue,
  initialTarget,
  onClose,
}: {
  sessionId: string;
  initialVenue?: TownVenueId;
  initialTarget?: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<TownData | null>(null);
  const visit = data?.visit;
  const v = visit?.v;
  const venue = (v?.venue || initialVenue || "market") as TownVenueId;
  const light: WardLight = (visit?.clock.period ?? 0) >= 2 ? "night" : "day";
  const [expanded, setExpanded] = useState(false);
  const [pendingRoom, setPendingRoom] = useState("");
  const [selectedGuest,selectGuest]=useState("");
  const [reading, setReading] = useState(false);
  const [moving, setMoving] = useState(false);
  const [writing, setWriting] = useState(false);
  const lock = useRef(false),
    seq = useRef(0);
  const started = useRef(false);
  const blocked = moving || writing;
  const room = v?.room || "";
  const zone = v?.zone || "";
  const place = visit?.place || "坊市";
  const activeShop = visit?.shopId as MarketTab | undefined;
  const key = [sessionId, venue, room, zone,visit?.entry.outside?"out":"in"].join("/");
  const [liveStage,setLiveStage]=useState("");
  const drafts = useRef(new Map<string, string>());
  const picture =
    venue === "courtyard"
      ? room || (light === "day" ? "court" : "")
      : venue === "workshop"
        ? "works"
        : venue === "brothel" && room
          ? "hall"
          : "";
  const site=visit?.site
  const focus=!!visit&&!visit.closed&&!visit.entry.outside&&!visit.entry.infiltrated&&!v?.night.scene&&
    ["market","merchant-street","blackmarket","erotic-shop","arena","bank","workshop"].includes(venue)
  const sidebar=useRef<HTMLElement>(null)
  useEffect(()=>{if(focus&&sidebar.current)sidebar.current.scrollTop=0},[focus,key])
  const fallbackBg = nightPicture(visit) || (picture
    ? "/weaver/ward/" + picture + ".webp"
    : wardImage(activeShop || venue, light));
  const [failedRoom,setFailedRoom]=useState("")
  const interior=site&&roomPaintings.includes(site.code)?"/weaver/ward/rooms/"+site.code.replace("/","-")+".webp":""
  const curBg=interior&&failedRoom!==interior?interior:fallbackBg
  const [targetName, setTargetName] = useState<string>(initialTarget || "");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [draftSeed, setDraftSeed] = useState("");
  const [marketTab, setMarketTab] = useState<MarketTab | null>(null);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [arenaOpen, setArenaOpen] = useState(false);
  const [subDungeon, setSubDungeon] = useState(false);
  const [courtyardOpen, setCourtyardOpen] = useState(false);
  const [brothelOpen, setBrothelOpen] = useState(false);
  const [shopsOpen, setShopsOpen] = useState(false);
  const [arenaLifeOpen, setArenaLifeOpen] = useState(false);
  const [capsOpen, setCapsOpen] = useState(false);
  const [awayOpen, setAwayOpen] = useState(false);
  const [talkTarget, setTalkTarget] = useState<string | null>(null);
  const [rightPinned, setRightPinned] = useState(false);

  const buildings = useMemo(
    () => listDistrictBuildings().filter((b) => b.status === "open"),
    [],
  );
  const curBuilding = useMemo(
    () => buildings.find((b) => b.id === venue) || buildings[0],
    [buildings, venue],
  );

  const flash = useCallback((text: string) => {
    setNotice(text);
    setErr("");
  }, []);

  const load = useCallback(async () => {
    const request = ++seq.current;
    try {
      const r = await fetch(
        `/api/game/world/town?sessionId=${encodeURIComponent(sessionId)}`,
        { cache: "no-store" },
      );
      const j = await r.json();
      if (request !== seq.current) return;
      if (!r.ok || !j?.ok) {
        setErr(j?.error || "打不开城镇");
        return;
      }
      setData(j as TownData);
      setErr("");
    } catch {
      setErr("网络不稳");
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(
    () =>
      onLedgerChanged(() => {
        void load();
      }),
    [load],
  );

  useEffect(() => {
    document.body.classList.add("ts-panel-open");
    return () => {
      document.body.classList.remove("ts-panel-open");
    };
  }, []);

  const pcCard = useMemo(
    () => data?.cards.find((c) => c.isSelf) || null,
    [data],
  );

  const perform = useCallback(
    async (op: string, payload: Record<string, unknown> = {}) => {
      if (!v || lock.current || writing) return;
      lock.current = true;
      setMoving(true);
      setErr("");
      setNotice("");
      try {
        const res = await fetch("/api/game/world/visit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...payload,
            sessionId,
            op,
            revision: v.revision,
          }),
        });
        const j = await res.json();
        if (!res.ok || !j.ok) {
          await load();
          setErr(j.error || "行动失败");
          return;
        }
        seq.current++;
        setData((d) => (d ? { ...d, visit: j.visit } : d));
        if(op==="enter"||j.visit.place!==place)setLiveStage("");
        if (j.visit.v.night.scene || op === "enter" || j.visit.place !== place) {
          setTalkTarget(null);
          setTargetName("");
          setDraftSeed("");
          setReading(false);
          setExpanded(false);
          setRightPinned(false);
        }
        if (op === "private") {
          const name = String(payload.target);
          setTalkTarget(name);
          setDraftSeed(
            "我想和" +
              name +
              "单独相处，轻声问对方今夜是否愿意与我亲近，等对方回答。",
          );
          setReading(true);
        }
        flash(j.msg);
        if(op==="enter")selectGuest("");
        if (op !== "enter"||j.visit.city?.rows?.length||j.visit.street?.locals?.length||["inn","manor","homes"].includes(j.visit.v.venue)) {
          notifyLedgerChanged("market");
          await load();
        }
      } catch {
        setErr("网络中断，请刷新进度后再试。");
        await load();
      } finally {
        lock.current = false;
        setMoving(false);
      }
    },
    [sessionId, v, writing, place, load, flash],
  );
  const enter = useCallback(
    (id: string, r = "", z = "") => {
      if (id === "courtyard" && r && !visit?.own) {
        setPendingRoom(r);
        setCourtyardOpen(true);
        return;
      }
      void perform("enter", { venue: id, room: r, zone: z });
    },
    [perform, visit?.own],
  );
  useEffect(() => {
    if (!v || started.current) return;
    started.current = true;
    if (initialVenue && initialVenue !== v.venue) enter(initialVenue);
  }, [v, initialVenue, enter]);
  useEffect(() => {
    if (room && window.innerWidth <= 820)
      document.querySelector(".fv-view")?.scrollIntoView({ block: "start" });
  }, [key, room, reading]);
  const localCards = (data?.cards || []).filter(
    (c) => !c.dead && visit?.people.includes(c.name),
  );
  const awayCards = (data?.cards || []).filter(
    (c) => !c.dead && !c.isSelf && !visit?.people.includes(c.name),
  );
  const venueCards = localCards.filter(
    (c) => !visit?.sleeping.includes(c.name),
  );
  const activeNpc =
    venueCards.find((c) => c.name === targetName) || venueCards[0] || pcCard;
  const switchVenue = enter;
  const runAction = useCallback(
    (a: TownAction) => {
      const r = resolveTownAction(a);
      if (r.kind === "go") {
        switchVenue(r.venue);
        return;
      }
      if (r.kind === "open") {
        const p = r.panel;
        if ((MARKET_TABS as ReadonlyArray<string>).includes(p)) {
          setMarketTab(p as MarketTab);
          flash(`已打开「${a.label}」。`);
          return;
        }
        if (p === "tasks") {
          setTasksOpen(true);
          flash("已展开任务告示栏。");
          return;
        }
        if (p === "arena") {
          setArenaOpen(true);
          flash("已推开竞技场铁栅。");
          return;
        }
        if (p === "dungeon") {
          setSubDungeon(true);
          flash("已推开暗牢门。");
          return;
        }
        if (p === "courtyard") {
          setCourtyardOpen(true);
          flash("已推开庭院的门。");
          return;
        }
        if (p === "brothel") {
          setBrothelOpen(true);
          flash("已推开听雨楼的门。");
          return;
        }
        if (p === "shops") {
          setShopsOpen(true);
          flash("已翻开百业铺面。");
          return;
        }
        if (p === "arena-life") {
          setArenaLifeOpen(true);
          flash("已掀帘进了斗兽场看台。");
          return;
        }
        if (p === "caps") {
          setCapsOpen(true);
          flash("已翻开往事记录。");
          return;
        }
        flash(`未找到去处：${String(p)}`);
        return;
      }
      // fill：把玩家动作填进推演话框
      if (r.text) {
        setDraftSeed(r.text);
        flash("已把这句填入下方推演话框，可改后发送。");
      } else {
        flash(`「${a.label}」暂时没有可执行的动作。`);
      }
    },
    [flash, switchVenue],
  );

  async function restHere() {
    if (lock.current) return;
    lock.current = true;
    setMoving(true);
    setNotice("");
    try {
      const res = await fetch("/api/game/world/courtyard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, op: "rest" }),
      });
      const j = await res.json();
      if (!j.ok) {
        setErr(j.error);
        return;
      }
      flash(
        "歇息完毕 · 气血 +" +
          j.hpGain +
          " · 心境 +" +
          j.spiritGain +
          " · 体力 +" +
          j.staminaGain,
      );
      notifyLedgerChanged("courtyard");
      await load();
    } catch {
      setErr("歇息未确认，请刷新查看");
    } finally {
      lock.current = false;
      setMoving(false);
    }
  }
  const lastLog = data?.capsules?.[0];

  return (
    <div
      className="ts-overlay fv" data-reading={reading}
      data-light={light}
      role="dialog"
      aria-modal="true"
      aria-label="城镇"
    >
      <header className="ts-top">
        <div className="ts-top-left">
          <span data-testid="town-clock">{visit?.time || "读取时辰…"}</span>
          <span>第 {data?.round ?? "—"} 轮</span>
          <span className="ts-top-sep">|</span>
          <span>
            钱囊：{data ? `${data.wallet.amount} ${data.wallet.currency}` : "—"}
          </span>
          <span className="ts-top-sep">|</span>
          <span>关注：{data?.attitude.enforcementAttention ?? 0}</span>
          <span className="ts-top-sep">|</span>
          <span className="ts-top-place">
            {curBuilding?.name || "集市"} · {light === "day" ? "日景" : "夜景"}
          </span>
          {data?.journey && (
            <span className="ts-journey-pill">
              赶往{data.journey.to} {data.journey.legIndex}/
              {data.journey.totalLegs}
            </span>
          )}
        </div>
        <button type="button" className="ts-close" onClick={onClose}>
          返回正文 ✕
        </button>
      </header>

      <nav className="fv-nav" aria-label="前往地点">
        {buildings.map((b) => (
          <button
            key={b.id}
            type="button"
            data-venue={b.id} title={b.name}
            disabled={blocked || !visit}
            aria-current={venue === b.id ? "location" : undefined}
            onClick={() => enter(b.id)}
          >
            <img alt="" width="34" height="34" onError={e=>{const el=e.currentTarget;const badge=wardImage(b.id,"badge");if(!el.src.endsWith(badge))el.src=badge;else el.hidden=true}} src={["inn","manor","homes"].includes(b.id)?"/weaver/ward/night/"+(b.id==="homes"?"house1":b.id)+".webp":wardImage(b.id, "badge")} />
            {b.name}
          </button>
        ))}
      </nav>
      <div className="fv-body">
        <section className="fv-view">
          <img className="ts-bg-img" key={curBg} src={curBg} alt={place} onError={()=>{if(interior)setFailedRoom(interior)}} />
          {site&&!reading&&curBg===fallbackBg&&<TownStillLife code={site.code} open={()=>{
            const button=sidebar.current?.querySelector<HTMLButtonElement>(".fv-local button:enabled")
            button?.focus({preventScroll:true})
            button?.scrollIntoView({block:"center"})
          }}/>}
          <div className="fv-lead" hidden={!!v?.night.scene}>
            <div className="fv-path">
              {room && (
                <button
                  type="button"
                  disabled={blocked}
                  onClick={() => enter(venue, zone ? room : "")}
                >
                  ‹ 返回
                  {zone
                    ? visit?.doors.find((x) => x.id === room)?.name
                    : curBuilding?.name}
                </button>
              )}
              {place}
            </div>
            <h1>
              {place.replace(/ · (门前|潜入)$/,"").split(" · ").at(-1)} {visit?.entry.gate&&<em>{visit.entry.access}</em>}
              {visit?.closed && <em>打烊</em>}
            </h1>
            {!reading && (visit?.opening&&visit.entry.outside&&!v?.night.clues.some(c=>c.startsWith("裴宅"))?<p className="fv-opening">{visit.opening}</p>:
              <p>
                {visit?.entry.infiltrated?"已潜入屋内。留意脚步，随时可退回门外。":visit?.closed
                  ? "店门已闭。可在门外行动，或等到开门。"
                  : visit?.roomHint || "正在核对时辰…"}
              </p>
            )}
          </div>
          <div className="fv-story" hidden={!reading}>
            <ScenePlayBar
              key={liveStage||key}
              sessionId={sessionId}
              variant="stage"
              tone="dark"
              sceneTime={visit?.time}
              roomRounds={visit?.roomRounds}
              sceneHint={visit?.entry.infiltrated?"已潜入，留意周围动静。":visit?.entry.outside?"还在门前。点门前行动可观察、敲门或潜入。":visit?.closed ? "门已落闩。可在门外等候，或沿街探听。" : visit?.roomHint}
              scenePeople={visit?.people.length ? "眼前 · " + visit.people.map(n=>visit.sleeping.includes(n)?n+"（已睡）":n).join("、") : "近处暂无人声"}
              backdropImage={curBg}
              townScene
              sceneLabel={place}
              onBusyChange={setWriting}
              onDraftChange={(d) => drafts.current.set(key, d)}
              quickPeople={venueCards.map((c) => ({
                name: c.name,
                avatarUrl: c.avatarUrl,
                title: c.title || c.role,
              }))}
              talkTarget={
                talkTarget && venueCards.some((c) => c.name === talkTarget)
                  ? talkTarget
                  : null
              }
              onTalkTargetChange={(name) => {
                setTalkTarget(name);
                if (name) setTargetName(name);
              }}
              quickPrompts={[
                site?.ask||"留意此地的动静",
                site?"我在"+site.title+"仔细查找刚有人动过的痕迹。":"细看身边的物件",
                venueCards.length ? "问问在场的人近况" : "听听远处的声音",
              ]}
              placeholder={"在" + place + "，你打算做什么？"}
              defaultDraft={draftSeed || drafts.current.get(key) || ""}
              onTurnDone={() => {
                setLiveStage(current=>current||key);
                setNotice("");setTalkTarget(null);
                setDraftSeed("");
                void load();
                notifyLedgerChanged("market");
              }}
            />
          </div>
          {!reading && visit && v?.night.scene && <NightSequence sessionId={sessionId} x={visit} act={perform} busy={blocked}/>}
          {!reading && !v?.night.scene && (
            <div className="fv-bottom">
              {visit?.tavern&&<InnTables x={visit} selected={selectedGuest} select={selectGuest} busy={blocked}/>}
              {!visit?.tavern&&localCards.length > 0 && (
                <div className="fv-people">
                  {localCards.map((c) => (
                    <div key={c.name} style={{ display: "flex", alignItems: "center", gap: 3 }}>
                    <TownCardButton card={c} />
                    <button
                      type="button"
                      disabled={blocked}
                      onClick={() => {
                        if (visit?.sleeping.includes(c.name))
                          requestCharacterCard(c.name);
                        else {
                          setTalkTarget(c.name);
                          setReading(true);
                        }
                      }}
                    >
                      {c.name} ·{" "}
                      {visit?.sleeping.includes(c.name) ? "已睡" : "交谈"}
                    </button>
                    </div>
                  ))}
                </div>
              )}
              {!!visit?.doors.length&&room && (
                <button
                  className="fv-jump"
                  aria-expanded={expanded}
                  onClick={() => setExpanded(!expanded)}
                >
                  切换去处 · {visit?.zones.length || visit?.doors.length} 处{" "}
                  {expanded ? "▴" : "▾"}
                </button>
              )}
              <div hidden={!visit?.doors.length&&!visit?.zones.length}
                className={
                  room && !expanded ? "fv-choices folded" : "fv-choices"
                }
              >
                <div className="fv-sub">
                  {visit?.zones.length
                    ? "铺内分区"
                    : room
                      ? "同处去向"
                      : "选择去处"}
                </div>
                <div className="fv-doors">
                  {(visit?.zones.length ? visit.zones : visit?.doors || []).map(
                    (d) => (
                      <button
                        key={d.id}
                        type="button"
                        disabled={blocked}
                        data-room={d.id}
                        aria-pressed={
                          (visit?.zones.length ? zone : room) === d.id
                        }
                        onClick={() =>
                          visit?.zones.length
                            ? enter(venue, room, d.id)
                            : enter(venue, d.id)
                        }
                      >
                        <b>{d.name}</b>
                        <span>{d.hint}</span>
                      </button>
                    ),
                  )}
                </div>
              </div>
            </div>
          )}
        </section>
        <aside className="fv-side" ref={sidebar}>
          <div className="fv-switch">
            <button aria-pressed={!reading} onClick={() => setReading(false)}>
              {visit?.entry.outside?"门前行动":"现场行动"}
            </button>
            <button
              data-testid="town-play" disabled={!!v?.night.scene||moving}
              aria-pressed={reading}
              onClick={() => setReading(true)}
            >
              自由推演
            </button>
          </div>
          <div
            role={err ? "alert" : "status"}
            className={"fv-result " + (err ? "bad" : "")}
          >
            {err || notice || v?.last || "选择门牌进入，探索不耗时。"}
          </div>
          {visit && v && (
            <>
              {focus && <fieldset className="fv-controls fv-local" disabled={blocked} data-site={site?.code||activeShop||venue}>
                <legend>{site?.title||place.split(" · ").at(-1)} <small>· {3-v.step} 行动可用</small></legend>
                {site?<p>{site.scene}</p>:<div className="fv-local-doors">
                  {(visit.zones.length?visit.zones:visit.doors).map(d=>
                    <button key={d.id} onClick={()=>visit.zones.length?enter(venue,room,d.id):enter(venue,d.id)}>
                      {d.name} ›<small>{d.hint}</small>
                    </button>)}
                </div>}
                {visit.choices.map(c=><button key={c.id+"-"+c.target} data-op={c.id} onClick={()=>void perform(c.id,{target:c.target})}>
                  {c.label}<small>{c.hint}{c.cost?" · 耗 "+c.cost:""}</small>
                </button>)}
                {venue==="market"&&room==="board"&&<button onClick={()=>setTasksOpen(true)}>翻阅告示，挑一份委托 ›</button>}
                {venue==="arena"&&["stand","ring","box"].includes(room)&&<button onClick={()=>setArenaOpen(true)}>{room==="ring"?"上擂台挑战":room==="box"?"查看场次与下注":"看一场比武"} ›</button>}
                {activeShop&&<button onClick={()=>setMarketTab(activeShop)}>查看{venue==="erotic-shop"?"幽阁":visit.doors.find(d=>d.id===room)?.name}货架与交易 ›</button>}
                {(activeShop||venue==="arena")&&<button onClick={()=>activeShop?setShopsOpen(true):setArenaLifeOpen(true)}>查{site?.title||"此处"}的短工与委托 ›</button>}
                {site&&<button className="fv-local-ask" title={site.ask} onClick={()=>{
                  const previous=drafts.current.get(key)?.trim()
                  setTalkTarget(null);setTargetName("")
                  setDraftSeed(previous&&!previous.includes(site.ask)?previous+"\n"+site.ask:previous||site.ask)
                  setReading(true)
                }}>自由推演 · 拟稿<small>{site.ask}</small></button>}
                {!!site?.links.length&&<div className="fv-local-links">
                  <b>顺路可办</b>
                  {site.links.map(l=><button key={l.code+l.item} disabled={l.shut}
                    onClick={()=>enter(l.venue,l.room,l.zone)}>{l.place}{l.shut?" · 已打烊":" ›"}
                    <small>{l.held?"携带":"可取"}{l.item} · {l.label}{l.need?"（需"+l.need+"）":""}</small></button>)}
                </div>}
              </fieldset>}
              <CityCompany sessionId={sessionId} select={selectGuest} x={visit} selected={selectedGuest} busy={blocked} act={perform} talk={name=>{setTalkTarget(name);setTargetName(name);setReading(true)}}/>
              {visit.street&&!v.night.scene&&<TownResidents street={visit.street} people={visit.city?.rows} busy={blocked} act={perform} open={requestCharacterCard}
                enter={(venue,room)=>void perform("enter",{venue,room})}
                talk={(name,draft)=>{setTalkTarget(name);setTargetName(name);setDraftSeed(draft||"");setReading(true)}}/>}
              <div className="fv-sub">此处可做　·　警觉 {v.hot}</div>
              <fieldset disabled={blocked} className="fv-controls">
                {visit.tavern&&!v.night.scene&&(!selectedGuest||visit.tavern.cards.some(a=>a.name===selectedGuest))&&<InnMenu x={visit} selected={selectedGuest} act={perform} talk={name=>{setTalkTarget(name);setTargetName(name);setReading(true)}}/>}
                <NightActions x={visit} act={perform} busy={moving}/>
                {!v.night.scene&&<>
                {venue === "courtyard" && (
                  <>
                    {!visit.own && (
                      <button onClick={() => setCourtyardOpen(true)}>
                        接过房契与钥匙
                      </button>
                    )}
                    {visit.own && room === "main" && (
                      <button onClick={() => void restHere()}>
                        歇息一时段<small>全院一起恢复 · 每轮一次</small>
                      </button>
                    )}
                    {visit.own && (
                      <button onClick={() => setCourtyardOpen(true)}>
                        {room ? "安排入住与换房" : "住客与庭院管理"}
                        <small>本人、伴侣、队友、随行者 · 支线与洗衣</small>
                      </button>
                    )}
                  </>
                )}
                {!focus&&visit.choices.map((c) => (
                  <button
                    key={c.id + "-" + c.target}
                    data-op={c.id}
                    onClick={() => void perform(c.id, { target: c.target })}
                  >
                    {c.label}
                    <small>
                      {c.hint}
                      {c.cost ? " · 耗 " + c.cost : ""}
                    </small>
                  </button>
                ))}
                {!focus && activeShop && !visit.entry.outside && !visit.closed && (
                  <>
                    <button onClick={() => setMarketTab(activeShop)}>
                      查看货架与交易
                    </button>
                    <button onClick={() => setShopsOpen(true)}>
                      百业 · 短工与委托
                    </button>
                  </>
                )}
                {venue === "market" && !(focus&&room==="board") && (
                  <button onClick={() => setTasksOpen(true)}>任务告示栏</button>
                )}
                {venue === "arena" && !visit.entry.outside && !visit.closed && (!focus||!["stand","ring","box"].includes(room)) && (
                  <>
                    <button onClick={() => setArenaOpen(true)}>
                      进入擂台与观战
                    </button>
                    {!focus&&<button onClick={() => setArenaLifeOpen(true)}>赛程与场内差事</button>}
                  </>
                )}
                {venue === "dungeon" && (
                  <button onClick={() => setSubDungeon(true)}>
                    暗牢管理与卷宗
                  </button>
                )}
                {venue === "brothel" && !visit.entry.outside && !visit.closed && (
                  <button onClick={() => setBrothelOpen(true)}>
                    听雨楼 · 人物与经营
                  </button>
                )}
                {venue === "courtyard" && (
                  <button onClick={() => enter("dungeon")}>下暗牢</button>
                )}
                {venue === "dungeon" && (
                  <button onClick={() => enter("courtyard")}>上庭院</button>
                )}
                {venue === "erotic-shop" && (
                  <button onClick={() => enter("market")}>
                    按当前衣着出街
                  </button>
                )}
                <details>
                  <summary>交谈与其他去处</summary>
                  {VENUE_ACTIONS[venue]
                    .filter((a) => a.fill || a.go)
                    .filter(
                      (a) =>
                        ![
                          "在院里歇一轮",
                          "院里的人",
                          "议价立约",
                          "带状走街",
                          "上庭院",
                          "下暗牢",
                        ].includes(a.label),
                    )
                    .map((a) => (
                      <button
                        key={a.label}
                        onClick={() => {
                          runAction(a);
                          if (a.fill) setReading(true);
                        }}
                      >
                        {a.label}
                        {a.fill ? " · 拟稿" : ""}
                      </button>
                    ))}
                </details>
                <div className="fv-sub">时辰　·　{visit.time}</div>
                <div className="fv-time">
                  <button onClick={() => void perform("wait")}>下一时段</button>
                  <button
                    onClick={() =>
                      void perform(visit.clock.period === 3 ? "dawn" : "night")
                    }
                  >
                    {visit.clock.period === 3 ? "等到天亮" : "等到夜里"}
                  </button>
                </div>
                <div className="fv-sub">街面委托 · 第 {v.serial + 1} 站</div>
                <button
                  onClick={() => enter(visit.goal.venue, visit.goal.room)}
                >
                  {visit.goal.label}
                  <small>前往{visit.goal.name} ›</small>
                </button>
                {visit.clue && <p>{visit.clue}</p>}
                <details>
                  <summary>行囊与近况 · {v.trail.length}</summary>
                  <p>
                    {v.tokens.join("、") || "暂无见闻"}
                    {!!visit.roomItems?.length&&<><br/>随身物件 · {visit.roomItems.join("、")}</>}
                    <br />
                    木料 {v.supply} · 存款 {v.deposit} · 托管 {v.escrow}
                  </p>
                  {v.stolen.map((t) => (
                    <p key={t}>待归还 · {t}</p>
                  ))}
                  {[...v.trail].reverse().map((t, i) => (
                    <p key={i}>{t}</p>
                  ))}
                </details>
                <button onClick={() => setCapsOpen(true)}>往事记录</button></>}
              </fieldset>
            </>
          )}
        </aside>
      </div>
      <div className={`ts-right-dock${rightPinned ? " is-pinned" : ""}`}>
        <button
          type="button"
          className="ts-right-handle"
          onClick={() => setRightPinned((v) => !v)}
          title={
            rightPinned ? "收起人物栏" : "展开/固定人物栏（靠近也会自动滑出）"
          }
        >
          人物 · {venueCards.length}
        </button>
        <aside className="ts-right is-autohide" aria-label="人物">
          <button
            type="button"
            className="ts-pin-btn"
            onClick={() => setRightPinned((v) => !v)}
            title={rightPinned ? "取消固定（恢复靠近展开）" : "固定展开人物栏"}
          >
            {rightPinned ? "已固定 · 点收起" : "固定人物栏"}
          </button>
          {pcCard && (
            <div
              className="ts-card is-pc"
              style={{ cursor: "pointer" }}
              onClick={() => requestCharacterCard(pcCard.name)}
              title="点开角色卡查看声望、堕落与记忆"
            >
              <div className="ts-card-top">
                <div className="ts-avatar">
                  <AvatarImg url={pcCard.avatarUrl} name={pcCard.name} />
                </div>
              </div>
              <div className="ts-card-meta">
                <strong>{pcCard.name}</strong>
                <small>{data?.currentPlace || "坊市"}</small>
              </div>
              <div className="ts-self-brief">
                <div className="ts-self-chips">
                  {(data?.meStatus?.tags?.length
                    ? data.meStatus.tags
                    : ["衣冠齐整"]
                  ).map((t) => (
                    <span
                      key={t}
                      className={`ts-self-chip${t === "衣冠齐整" ? " is-ok" : ""}`}
                    >
                      {t}
                    </span>
                  ))}
                </div>
                {data?.partyMembers && data.partyMembers.length > 0 && (
                  <div className="ts-self-line">
                    同行：{data.partyMembers.join("、")}
                  </div>
                )}
                {data?.partyBuffs &&
                  data.partyBuffs.map((b) => (
                    <div key={b.id} className="ts-self-line is-buff">
                      {b.label}
                    </div>
                  ))}
                {data?.meStatus?.clothing &&
                  data.meStatus.clothing.length > 0 && (
                    <div className="ts-self-line is-dim">
                      {data.meStatus.clothing.slice(0, 2).join(" · ")}
                    </div>
                  )}
                <div className="ts-self-hint">点开看角色卡</div>
              </div>
            </div>
          )}

          {activeNpc && (
            <div
              className="ts-card"
              style={{ cursor: "pointer" }}
              onClick={() => requestCharacterCard(activeNpc.name)}
              title="查看档案"
            >
              {activeNpc.forSale && (
                <span className="ts-grade">
                  待售 {activeNpc.slavePrice ?? ""}
                </span>
              )}
              {!activeNpc.forSale && activeNpc.arenaRank && (
                <span className="ts-grade">斗 · {activeNpc.arenaRank}</span>
              )}
              <div className="ts-card-top">
                <div className="ts-avatar">
                  <AvatarImg url={activeNpc.avatarUrl} name={activeNpc.name} />
                </div>
                <div
                  className="ts-axes-col"
                  aria-label={`${activeNpc.name}的关系四轴（0–100，来自角色卡）`}
                >
                  <span
                    className="ts-ax aff"
                    title={`好感 ${activeNpc.axes.affection}：${activeNpc.name}对你的喜欢与亲近程度（0–100，来自角色卡）`}
                  >
                    <em>好感</em>
                    <b>{activeNpc.axes.affection}</b>
                  </span>
                  <span
                    className="ts-ax tru"
                    title={`信任 ${activeNpc.axes.trust}：${activeNpc.name}对你的信任与托付意愿（0–100，来自角色卡）`}
                  >
                    <em>信任</em>
                    <b>{activeNpc.axes.trust}</b>
                  </span>
                  <span
                    className="ts-ax des"
                    title={`情动 ${activeNpc.axes.desire}：${activeNpc.name}对你的心动与欲望（0–100，来自角色卡）`}
                  >
                    <em>情动</em>
                    <b>{activeNpc.axes.desire}</b>
                  </span>
                  <span
                    className="ts-ax fea"
                    title={`畏惧 ${activeNpc.axes.fear}：${activeNpc.name}对你的害怕与压迫感（0–100，来自角色卡）`}
                  >
                    <em>畏惧</em>
                    <b>{activeNpc.axes.fear}</b>
                  </span>
                </div>
              </div>
              <div className="ts-card-meta">
                <strong>{activeNpc.name}</strong>
                <small>{activeNpc.role || activeNpc.title}</small>
              </div>
              <div
                className="ts-ax-src"
                title="数值直接取自角色卡的关系四轴（0–100）；点开角色卡修改后，关闭时这里会同步刷新"
              >
                四轴来自角色卡 · 0–100 · 点卡查看/修改
              </div>
            </div>
          )}

          <div className="ts-roster">
            <div className="ts-roster-h">本城与同行</div>
            {venueCards.map((c) => {
              const isTalkLocked = talkTarget === c.name;
              return (
                <div key={c.name} className={`ts-roster-btn${isTalkLocked ? " is-on" : ""}`}>
                <TownCardButton card={c} />
                <button
                  type="button"
                  style={{ minWidth: 0, flex: 1, textAlign: "left", cursor: "pointer" }}
                  title={
                    isTalkLocked
                      ? `再点一下切回自由推演`
                      : `点一下偏向与${c.name}对话`
                  }
                  onClick={() => {
                    const next = isTalkLocked ? null : c.name;
                    setTalkTarget(next);
                    setTargetName(c.name);
                    setReading(true);
                    flash(
                      next
                        ? `偏向与${c.name}对话；再点一次切回自由推演。`
                        : "已切回自由推演。",
                    );
                  }}
                >
                  <span
                    style={{
                      display: "block",
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <b>
                      {c.name}
                      {isTalkLocked ? " · 对话中" : ""}
                    </b>
                    <small
                      style={{
                        display: "block",
                        fontSize: 11.5,
                        opacity: 0.85,
                      }}
                    >
                      {c.imprisoned ? "在押" : c.title || c.role}
                    </small>
                  </span>
                </button>
                </div>
              );
            })}

            {awayCards.length > 0 && (
              <div className="ts-away-wrap">
                <button
                  type="button"
                  className="ts-away-toggle"
                  onClick={() => setAwayOpen((v) => !v)}
                >
                  <span>不在此处 · {awayCards.length}</span>
                  <span>{awayOpen ? "收起" : "展开"}</span>
                </button>
                {awayOpen && (
                  <div className="ts-away-list">
                    {awayCards.map((c) => (
                      <div key={c.name} className={`ts-roster-btn is-away${activeNpc?.name === c.name ? " is-on" : ""}`}>
                      <TownCardButton card={c} />
                      <button
                        type="button"
                        style={{ minWidth: 0, flex: 1, cursor: "pointer", textAlign: "left" }}
                        onClick={() => {
                          setTargetName(c.name);
                          flash(`已选看${c.name}。`);
                        }}
                      >
                        <span
                          style={{
                            display: "block",
                            minWidth: 0,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          <b>{c.name}</b>
                          <small
                            style={{
                              display: "block",
                              fontSize: 11,
                              opacity: 0.78,
                            }}
                          >
                            {c.faction || c.role || "远方"}
                          </small>
                        </span>
                      </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {marketTab && (
        <TownMarketDrawer
          light={light}
          townPlace={place}
          sessionId={sessionId}
          sagaId={data?.sagaId}
          initialTab={marketTab}
          onClose={() => {
            setMarketTab(null);
            void load();
          }}
          onChanged={() => {
            void load();
            notifyLedgerChanged("market");
          }}
          onOpenNpc={(name) => requestCharacterCard(name)}
        />
      )}

      {tasksOpen && (
        <div className="ts-sub-layer ts-tasks-layer" role="presentation">
          <div
            className="ts-tasks-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="任务告示栏"
          >
            <div className="ts-tasks-head">
              <span className="ts-tasks-h">
                <i aria-hidden="true">榜</i>任务告示栏
              </span>
              <button
                type="button"
                className="ts-close"
                aria-label="关闭任务告示栏"
                onClick={() => {
                  setTasksOpen(false);
                  void load();
                }}
              >
                返回 ✕
              </button>
            </div>
            <div className="ts-tasks-body">
              <TaskPanel
                sessionId={sessionId}
                sagaId={data?.sagaId}
                onClose={() => {
                  setTasksOpen(false);
                  void load();
                }}
                onAct={() => {
                  setTasksOpen(false);
                  void load();
                }}
              />
            </div>
          </div>
        </div>
      )}

      {arenaOpen && (
        <ArenaDrawer
          light={light}
          townPlace={place}
          sessionId={sessionId}
          onClose={() => {
            setArenaOpen(false);
            void load();
          }}
        />
      )}

      {subDungeon && (
        <DungeonPanel
          townPlace={place}
          sessionId={sessionId}
          meName={data?.me}
          initialTarget={activeNpc?.name || data?.me || ""}
          onClose={() => {
            setSubDungeon(false);
            void load();
            notifyLedgerChanged("dungeon");
          }}
        />
      )}

      {courtyardOpen && (
        <CourtyardPanel
          initialRoom={pendingRoom || room}
          onAccepted={() => {
            if (pendingRoom) {
              setCourtyardOpen(false);
              void perform("enter", {
                venue: "courtyard",
                room: pendingRoom,
                zone: "",
              });
              setPendingRoom("");
            }
          }}
          onEnter={(id) => {
            setCourtyardOpen(false);
            enter("courtyard", id);
          }}
          sessionId={sessionId}
          onClose={() => {
            setCourtyardOpen(false);
            setPendingRoom("");
            void load();
            notifyLedgerChanged("courtyard");
          }}
        />
      )}

      {brothelOpen && (
        <BrothelPanel
          initialRoom={room}
          sessionId={sessionId}
          onClose={() => {
            setBrothelOpen(false);
            void load();
            notifyLedgerChanged("brothel");
          }}
        />
      )}

      {shopsOpen && (
        <TownLifePanel
          sessionId={sessionId}
          initialTab="shops"
          initialShop={activeShop}
          initialZone={venue === "erotic-shop" ? room : zone}
          onClose={() => {
            setShopsOpen(false);
            void load();
            notifyLedgerChanged("shops");
          }}
          onDraft={(text) => {
            setShopsOpen(false);
            void load();
            setDraftSeed(text);
            setReading(true);
            flash("已把这句带回下方推演话框——改不改都随你，发出去由正文接。");
          }}
        />
      )}

      {arenaLifeOpen && (
        <TownLifePanel
          sessionId={sessionId}
          initialTab="arena"
          initialZone={room}
          onClose={() => {
            setArenaLifeOpen(false);
            void load();
            notifyLedgerChanged("arena");
          }}
          onDraft={(text) => {
            setArenaLifeOpen(false);
            void load();
            setDraftSeed(text);
            setReading(true);
            flash("已把这句带回下方推演话框——改不改都随你，发出去由正文接。");
          }}
        />
      )}

      {capsOpen && (
        <div className="ts-caps-modal" onClick={() => setCapsOpen(false)}>
          <div className="ts-caps-box" onClick={(e) => e.stopPropagation()}>
            <div className="ts-caps-head">
              <span>往事记录</span>
              <button
                type="button"
                className="ts-close"
                onClick={() => setCapsOpen(false)}
              >
                关闭
              </button>
            </div>
            <div className="ts-caps-list">
              {(data?.capsules || []).length === 0 ? (
                <div style={{ color: "#9c8a75", fontSize: 12.5 }}>
                  暂无记录。
                </div>
              ) : (
                (data?.capsules || []).map((c) => (
                  <div key={c.id} className="ts-cap-item">
                    <div>{c.summary}</div>
                    <small>
                      第 {c.round} 轮 ·{" "}
                      {c.visibility === "public"
                        ? "众人可见"
                        : c.visibility === "secret"
                          ? "秘事"
                          : "现场"}
                    </small>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

