"use client";
import { SectLand } from "./SectLand";
import {FieldVisitors} from "./FieldVisitors";
import {ageMark} from "./role-age";
import {isDeepNight, isNightPeriod} from "@/core/game/world-clock";

/**
 * TownSandbox —— 城镇主界面（v3.104.0 · 可点性/延展性重做）
 *
 * 设计要点：
 *   - 每个按钮都挂在一张显式动作表（VENUE_ACTIONS）上：go=换场地、open=开铺面/面板、fill=填话推演；
 *     新增场地 = district 名录加一条 + 这里加一组动作，不用再改 switchVenue 白名单。
 *   - 动作执行一定给可见回执（notice）：切换场地、打开面板、填入话框都有提示，不存在点了没动静的按钮。
 *   - 新增「庭院」：暗牢上方的掩身之所（CourtyardPanel）。
 *   - 新增「青楼」：街尾红灯青楼（BrothelPanel · 青楼 M1 骨架，可进可出、九区可走）。
 *   - 顶栏快捷槽与原版铺面 / 告示 / 擂台 / 暗牢 / 幽阁 / 黑市 全部可点。
 */
import "@/styles/town-sandbox.css";
import "@/styles/town-visit.css";
import "@/styles/bank-coffer.css";
import {CityCompany} from "./CityCompany";
import {PartyBar} from "./PartyBar";
import {TownKitPanel} from "./TownKitPanel";
import {TownResidents} from "./TownResidents";
import type { publicVisit } from "@/core/game/night-story-server";

import {InnCast,InnStage} from "./InnStage";
import {JusticeStage} from "./JusticeStage";
import {NightActions,NightSequence,nightPicture} from "./NightPanel";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  listDistrictBuildings,
  type DistrictBuildingId,
} from "@/core/game/district";
import { notifyLedgerChanged, onLedgerChanged } from "@/core/game/ledger-bus";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { WorkshopBench } from "./workshop/WorkshopBench";
import benchStyles from "./workshop/bench.module.css";
import royalStyles from "./RoyalCourt.module.css";
import {PalaceScenery} from "./PalaceScenery";
import {PalaceActions} from "./PalaceActions";
import {ManuscriptDesk} from "./ManuscriptDesk";
import {TownStage,watchAge,castAt} from "./TownStage";
import {MASK_OFFER_LABEL,MASK_PRICE} from "@/core/game/mask-catalog";
import {roomScene} from "./room-actions";
import {WardBadge} from "./TownScenery";
import roomPaintings from "./room-paintings.json";
import { wardImage, type WardLight } from "./ward-art";
import { CaptiveCounter } from "./CaptiveCounter";
import { TownMarketDrawer } from "./TownMarketDrawer";
import { TaskPanel } from "./TaskPanel";
import { ArenaDrawer } from "./ArenaDrawer";
import { DungeonPanel } from "./DungeonPanel";
import { CourtyardPanel } from "./CourtyardPanel";
import { RainStage, RainMenu, rainArt, rainPeople, useRainRoster } from "./RainVenue";
import { BrothelPanel } from "./BrothelPanel";
import type { RainIntent } from "./BrothelPanel";
import { TownLifePanel } from "./TownLifePanel";
import { useWorldCommand } from "./WorldCommand";
import { ScenePlayBar } from "./ScenePlayBar";


interface TownCard {
  age?:number|null;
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
  const label = `查看${card.name}的角色卡 · ${ageMark(card.age)}`;
  return (
    <button type="button" className="ts-mini-av" aria-label={label} title={label}
      style={{ width: 40, height: 40, padding: 0, cursor: "pointer" }}
      onClick={() => requestCharacterCard(card.name, {
        name: card.name, age:card.age, role: card.role, title: card.title, background: card.bio, gender: card.gender,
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

import { resolveSceneMarkers } from "@/core/game/scene-markers";

export function TownSandbox({
  onEncounter,
  onInteract,
  onOpenChat,
  submittedInteraction,
  sessionId,
  initialVenue,
  initialTarget,
  onClose,
}: {
  sessionId: string;
  initialVenue?: TownVenueId;
  initialTarget?: string;
  onEncounter?: (loft:boolean)=>void;
  onInteract?: (name:string, presentNames?: string[])=>void;
  onOpenChat?: (who?:string)=>void;
  submittedInteraction?: { text: string; target?: string; skipRoll?: boolean; consume: () => void } | null;
  onClose: () => void;
}) {
  const [data, setData] = useState<TownData | null>(null);
  const command=useWorldCommand(sessionId);
  const visit = data?.visit;
  const v = visit?.v;
  const venue = (v?.venue || initialVenue || "market") as TownVenueId;
  const light: WardLight = isNightPeriod(visit?.clock.period ?? 0) ? "night" : "day";
  const [pendingRoom, setPendingRoom] = useState("");
  const [dieLine,setDieLine]=useState<{key:number,text:string}|null>(null);
  const [bloom,setBloom]=useState("");
  useEffect(()=>{if(!dieLine)return;const h=setTimeout(()=>setDieLine(null),4100);return()=>clearTimeout(h)},[dieLine]);
  const [selectedGuest,selectGuest]=useState("");
  const [workshop,setWorkshop]=useState<string|null>(null);
  const workshopDrafts=useRef(new Map<string,string>());
  const workshopSubmission=useRef<{shop:string;idea:string;scene:string;previous:string}|null>(null);
  const inWorkshop=venue==="merchant-street"&&(v?.room==="cloth"||v?.room==="sword");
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
  const shopKey=JSON.stringify([sessionId,data?.currentPlace,room]);
  const [liveStage,setLiveStage]=useState("");
  const drafts = useRef(new Map<string, string>());
  const picture =
    venue === "courtyard"
      ? room || (light === "day" ? "court" : "")
      : venue === "workshop"
        ? "works"
        : "";
  const site=visit?.site
  const focus=!!visit&&!visit.closed&&!visit.entry.outside&&!visit.entry.infiltrated&&!v?.night.scene&&
    ["market","merchant-street","blackmarket","erotic-shop","arena","workshop"].includes(venue)
  const fallbackBg = nightPicture(visit) || (venue==="brothel" && !visit?.closed ? rainArt(room,light) : picture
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
  const [towerTask,setTowerTask]=useState<string>();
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
  useEffect(()=>{
    if(!rightPinned)return;
    const close=(e:KeyboardEvent)=>{if(e.key==="Escape")setRightPinned(false)};
    window.addEventListener("keydown",close);
    return ()=>window.removeEventListener("keydown",close);
  },[rightPinned]);

  const buildings = useMemo(
    () => listDistrictBuildings().filter((b) => b.status === "open"),
    [],
  );
  const curBuilding = useMemo(
    () => buildings.find((b) => b.id === venue) || buildings[0],
    [buildings, venue],
  );

  useEffect(()=>{
    if(reading)return;
    const selected=document.querySelector<HTMLElement>(".fv-nav [aria-current=location]");
    const nav=selected?.parentElement;
    if(selected&&nav&&nav.scrollWidth>nav.clientWidth){
      nav.scrollLeft=selected.offsetLeft-nav.offsetLeft-(nav.clientWidth-selected.offsetWidth)/2;
    }
  },[venue,reading]);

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

  const performChecked = useCallback(
    async (op: string, payload: Record<string, unknown> = {}) => {
      if (!v || lock.current || writing) return false;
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
          return false;
        }
        seq.current++;
        setData((d) => (d ? { ...d, visit: j.visit } : d));
        if(op==="enter"||j.visit.place!==place)setLiveStage("");
        if (j.visit.v.night.scene || op === "enter" || j.visit.place !== place) {
          setTalkTarget(null);
          setTargetName("");
          setDraftSeed("");
          setReading(false);
          setRightPinned(false);
        }
        if (op === "private") {
          const name = String(payload.target);
          setTalkTarget(name);
          setDraftSeed(
            "我想和" +
              name +
              "单独说几句话。",
          );
          setReading(true);
        }
        if(/^骰点 /.test(j.msg))setDieLine({key:Date.now(),text:j.msg});
        if(op==="leaveBloom")setBloom("");
        flash(j.msg);
        if(op==="enter"||j.visit.place!==place)selectGuest("");
        if (op !== "enter"||j.visit.city?.rows?.length||j.visit.street?.locals?.length||["inn","manor","homes","palace"].includes(j.visit.v.venue)) {
          notifyLedgerChanged("market");
          await load();
        }
        return true;
      } catch {
        await load();
        setErr("网络中断，请重试。");
        return false;
      } finally {
        lock.current = false;
        setMoving(false);
      }
    },
    [sessionId, v, writing, place, load, flash],
  );
  const perform=useCallback(async(op:string,body?:Record<string,unknown>)=>{await performChecked(op,body)},[performChecked]);
  async function appeal(data:Record<string,unknown>){
    if(!visit||blocked||lock.current)return;
    lock.current=true;setMoving(true);
    try{
      const res=await fetch("/api/game/world/justice",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...data,action:"cry_injustice",sessionId,day:visit.clock.day,period:visit.clock.period})});
      const result=await res.json();
      await load();
      if(!result.ok)setErr(result.error||"代诉未能送达");
      else flash(result.note||result.result?.note||"原案已记下你的申诉。");
    }catch{setErr("代诉回执未送达，请重查原案。")}
    finally{lock.current=false;setMoving(false)}
  }
  const enter = useCallback(
    (id: string, r = "", z = "") => {
      if (id === "courtyard" && r && !visit?.own) {
        setPendingRoom(r);
        setCourtyardOpen(true);
        return;
      }
      void perform("enter", { venue: id, room: id === "brothel" && r === undefined ? "hall" : r, zone: z });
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
  }, [key, room, reading, venue === "brothel" ? v?.night.scene?.step : undefined]);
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
          flash("已推开青楼的门。");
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
  const [dismissedMarkers, setDismissedMarkers] = useState<string[]>([]);
  const [sentRain,sendRain]=useState<{text:string;target?:string;skipRoll?:boolean;consume:()=>void}|null>(null);
  // 现场输入、工坊托付、人物互动都交给当前城镇背景的自由推演入口。只在 ScenePlayBar 收到完整回执后清稿。
  const submitScene=(text:string, opts?:{target?:string;skipRoll?:boolean})=>{
    if(!text.trim()||blocked||lock.current||sentRain)return false;
    setLiveStage("");setTalkTarget(opts?.target||null);setTargetName(opts?.target||"");setDraftSeed(text);
    sendRain({text,target:opts?.target,skipRoll:opts?.skipRoll,consume:()=>sendRain(null)});
    setReading(true);
    return true;
  };
  useEffect(()=>{
    if(!submittedInteraction||!visit)return;
    const {text,target,skipRoll,consume}=submittedInteraction;
    if(!text.trim()){consume();return}
    consume();
    setLiveStage("");
    setTalkTarget(target||null);
    setTargetName(target||"");
    setDraftSeed(text);
    sendRain({text,target,skipRoll,consume:()=>sendRain(null)});
    setReading(true);
    flash("已留在当前场景，正在打开自由推演…");
  },[submittedInteraction,visit,flash]);
  const restriction=visit?.watch.held?"请先处理卫所事务":visit?.watch.guard?"请先回应盘查":
    visit?.entry.infiltrated||visit?.entry.outside||v?.night.scene?"请从正门进铺办理":
    visit?.closed?"店已打烊，开门后再来":"";
  function sendWorkshop(text:string){
    if(restriction||!inWorkshop||!submitScene(text))return false;
    // 断线后正文输入框已显示上次请求。重试时仍要保留委托前的正文草稿。
    const pending=workshopSubmission.current;
    const typed=drafts.current.get(key)||"";
    const previous=pending?.scene===key && typed.trim()===pending.idea?pending.previous:typed;
    workshopSubmission.current={shop:shopKey,idea:text,scene:key,previous};
    setWorkshop(null);
    return true;
  }
  const [rainSpot,setRainSpot]=useState<{name?:string;work?:boolean}>({});
  const [rainIntent,setRainIntent]=useState<RainIntent>();
  const bedroom=roomScene(visit);
  const [serviceKey,showService]=useState("");
  const roomId=bedroom ? key+"/"+visit?.crime.roomKey : "";
  const inBedroom=!!bedroom && !reading && serviceKey!==roomId;
  useEffect(()=>{showService("")},[roomId]);
  const hasRain=!!visit && venue==="brothel" && !visit.entry.outside && !visit.closed && !visit.entry.infiltrated;
  // 栖云酒楼整栋走「场景 + 人物」那一套：从大堂到柜房、客房、夜门前，都收进同一块 .iv-scene
  const inInn=!inBedroom && venue==="inn" && !!visit && !v?.night.scene;
  const innDesk=inInn && !reading ? {
    x: visit!, sessionId, busy: blocked,
    selected: selectedGuest, select: selectGuest,
    act: perform,
    talk: (name: string) => { setTalkTarget(name); setTargetName(name); setReading(true); },
    submit: (text: string) => {
      setLiveStage(""); setTalkTarget(null); setDraftSeed(text);
      sendRain({ text, consume: () => sendRain(null) }); setReading(true);
    },
    enter,
    free: (draft?: string, target?: string) => {
      if (draft) {
        setLiveStage("");
        setTalkTarget(target || null);
        setTargetName(target || "");
        setDraftSeed(draft);
      }
      setReading(true);
    },
    onInteract: onInteract ? (name: string) => onInteract(name, Array.from(new Set([...(visit?.people || []), ...(visit?.residents || []).map((r) => r.name)]))) : undefined,
    records: () => setCapsOpen(true),
    wallet: data?.wallet || { amount: 0, currency: "灵石" },
    avatars: Object.fromEntries(localCards.map((c) => [c.name, c.avatarUrl])),
    party: data?.partyMembers || [],
    partyBuffs: data?.partyBuffs || [],
    notice: notice || "",
    error: err,
  } : null;
  // 巡守卫所整栋走「值房 / 悬赏墙 / 监牢 / 公堂」一屏融入态，不弹二级面板
  const inJustice=!inBedroom && venue==="justice" && !!visit && !v?.night.scene;
  const justiceDesk=inJustice && !reading ? {
    x:visit!, act:perform, enter,
    sessionId,
    venue,
    room: room || "duty",
    busy: blocked,
    wallet: data?.wallet?.amount || 0,
    currency: data?.wallet?.currency || "灵石",
    party: data?.partyMembers || [],
    bag: Object.fromEntries((visit?.roomItems || []).map((k) => [k, 1])),
    notice: notice || "",
    error: err,
    onDone: () => void load(),
    onToast: (msg: string, bad?: boolean) => { if (bad) setErr(msg); else setNotice(msg); },
  } : null;
  const roster=useRainRoster(sessionId,hasRain,brothelOpen||tasksOpen,load,
    [key,visit?.time,v?.revision,visit?.people.join("|"),visit?.sleeping.join("|")].join("/"));
  const upstairs=roster.data?.tower;
  const rosterFilter=upstairs?.room===room&&!v?.night.scene?upstairs.roster:undefined;
  const inspect=hasRain ? visit.choices.find(c=>c.id==="inspect") : undefined;
  const rain=hasRain && !reading && !inBedroom ? {
    room,light,roster,sessionId,sagaId:data?.sagaId,initialFocus:rainSpot.name,workFirst:rainSpot.work,task:(id?:string)=>{setTowerTask(id);setTasksOpen(true)},locked:blocked || brothelOpen || tasksOpen,message:notice||v?.last,error:err,
    talk:(name:string)=>void perform("cityTalk",{target:name}),
    meeting:!!v?.night.scene,
    time:visit.time, trail:v?.trail, records:()=>setCapsOpen(true),
    wait:()=>void perform("wait"), read:()=>setReading(true),
    submit:(text:string)=>{
      setLiveStage("");setTalkTarget(null);setDraftSeed(text);
      sendRain({text,consume:()=>sendRain(null)});setReading(true);
    },
    people:rainPeople(room,localCards,visit.sleeping,visit.city?.rows,[roster.data?.live?.stage,roster.data?.seat?.name,...(roster.data?.live?.guests.map(g=>g.name)||[])].filter((n):n is string=>!!n)).filter(x=>!rosterFilter||rosterFilter.includes(x.name)),
    go:(id:string)=>{setRainSpot({});enter("brothel",id)},
    launch:(intent?:RainIntent)=>{
      if(intent?.action==="book"||intent?.action==="work"){
        setRainSpot({name:intent.name,work:intent.action==="work"});
        enter("brothel",roster.data?.seat?"chamber":"hall");return;
      }
      setRainIntent(intent);setBrothelOpen(true)
    },
    draft:(text:string)=>{
      const current=drafts.current.get(key)?.trim();
      setLiveStage("");setTalkTarget(null);
      setDraftSeed(current && !current.includes(text) ? current+"\n"+text : current || text);
      setReading(true);
    },
    inspect:inspect && {...inspect,run:()=>void perform(inspect.id,{target:inspect.target})},
    observe:()=>void perform("observe"),
  }:null;

  const nightProps={
    currency:data?.wallet.currency||"灵石",
    wallet:data?.wallet.amount||0,
    avatars:Object.fromEntries(localCards.map(c=>[c.name,c.avatarUrl])),
    onInteract:onInteract?(name:string)=>onInteract(name,Array.from(new Set([...(visit?.people||[]),...(visit?.residents||[]).map(r=>r.name)]))):undefined,
    onFreePlay:(draft:string,target?:string)=>{
      setLiveStage("");
      setTalkTarget(target||null);
      setTargetName(target||"");
      setDraftSeed(draft);
      setReading(true);
    },
  };
  const stageMarkers = visit && v
    ? resolveSceneMarkers({
        venue: v.venue,
        room: v.room,
        day: visit.clock.day,
        period: visit.clock.period,
        outside: visit.entry.outside,
        closed: visit.closed,
        infiltrated: visit.entry.infiltrated,
        people: visit.people,
        residentNames: (visit.residents || []).map((r) => r.name),
        clueCount: v.night.clues.filter((c) => c.startsWith("裴宅")).length,
        hasActiveScene: !!v.night.scene,
        restricted: !!(visit.watch.held || visit.watch.guard),
        dismissed: dismissedMarkers,
      })
    : [];
  const stage=!!visit&&!reading&&!v?.night.scene&&!rain&&!innDesk&&!justiceDesk;
  const present=visit?castAt(visit,localCards,data?.partyMembers||[]):[];
  const royalSpeaker=reading&&visit?.palace&&!visit.palace.hidden&&!!visit.palace.staff.length
    ?present.find(c=>c.name===talkTarget&&c.src):undefined;
  const watchYears=(name:string)=>ageMark(data?.cards.find(c=>c.name===name)?.age??(visit&&watchAge(visit,name)));
  return (
    <div
      data-stage={stage?"open":undefined} data-watch-scene={v?.night.scene&&!reading?"open":undefined}
      className="ts-overlay fv" data-reading={reading} data-rain={rain?"inside":undefined}
      data-inn={innDesk?"inside":undefined}
      data-justice={justiceDesk?"inside":undefined}
      data-light={light}
      role="dialog"
      aria-modal="true"
      aria-label="城镇"
    >
      {command.panel}
      {workshop===shopKey && inWorkshop && <WorkshopBench key={shopKey}
        sessionId={sessionId} seed={workshopDrafts.current.get(shopKey)||""}
        onDraft={text=>workshopDrafts.current.set(shopKey,text)}
        busy={blocked||!!sentRain} restricted={restriction}
        onClose={()=>setWorkshop(null)} onWait={()=>perform("dawn")}
        onSend={sendWorkshop}
        onStory={text=>{
          const current=drafts.current.get(key)?.trim();
          setDraftSeed(current && !current.includes(text) ? current+" "+text : current || text);
          setLiveStage("");setTalkTarget(null);setTargetName("");setWorkshop(null);setReading(true);
        }}/>}
      <header className="ts-top">
        <div className="ts-top-left">
          <span data-testid="town-clock">{visit?.time || "读取时辰…"}</span>
          {!inBedroom && <span>第 {data?.round ?? "—"} 轮</span>}
          {!inBedroom && <span className="ts-top-sep">|</span>}
          <span>
            钱囊：{data ? `${data.wallet.amount} ${data.wallet.currency}` : "—"}
          </span>
          {!inBedroom && <span className="ts-top-sep">|</span>}
          {!inBedroom && <span>关注：{data?.attitude.enforcementAttention ?? 0}</span>}
          {!inBedroom && <span className="ts-top-sep">|</span>}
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
        {!reading && !marketTab && venue==="blackmarket" && visit && !visit.closed && !visit.entry.infiltrated &&
          !visit.watch.guard && !visit.watch.held && !v?.night.scene && (visit.watch.hasMask
            ? <button type="button" className="ts-close" disabled={blocked} onClick={()=>void perform("wearMask")}>{visit.watch.masked?"摘下":"戴上"}面具</button>
            : room!=="lane"
              ? <button type="button" className="ts-close" disabled={blocked} onClick={()=>enter("blackmarket","lane")}>买面具</button>
              : visit.choices.filter(a=>a.label===MASK_OFFER_LABEL).map(a=><button key={a.id} type="button" className="ts-close"
                disabled={blocked} title={a.hint} onClick={()=>void perform(a.id,{target:a.target})}>买面具 · {MASK_PRICE} {data?.wallet.currency}</button>))}
        {!reading && !marketTab && !brothelOpen && visit && !visit.entry.outside && !visit.closed && !visit.entry.infiltrated &&
          ((venue==="blackmarket" && (room==="black" || room==="slave")) || (hasRain && room==="hall" && upstairs?.place==="floor")) &&
          <CaptiveCounter key={sessionId+key} compact sessionId={sessionId} disabled={blocked || !!v?.night.scene}/>}
        {bedroom && !reading && serviceKey===roomId && <button type="button" className="ts-close" disabled={blocked} onClick={()=>showService("")}>回寝房</button>}
        {onEncounter && <button type="button" className="ts-close" disabled={blocked || !!v?.night.scene} onClick={()=>onEncounter(!!rain && room==="loft" && rain.people.some(x=>x.name==="白蘅") && !visit?.sleeping.includes("白蘅"))}>游历</button>}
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
            disabled={blocked || !visit || !!visit.watch.guard || (visit.watch.held&&b.id!=="justice")}
            aria-current={venue === b.id ? "location" : undefined}
            onClick={() => enter(b.id)}
          >
            <WardBadge venue={b.id}/>
            <span>{b.name}</span>
          </button>
        ))}
      </nav>
      {dieLine&&<div key={dieLine.key} role="status" className="watch-die"><b>{dieLine.text.split(" ")[1]}</b><span>{dieLine.text}</span></div>}
      {visit && !justiceDesk && (visit.watch.guard||visit.watch.patrol.length>0||visit.watch.flower.length>0||visit.watch.held)&&
        <div className="watch-strip" data-alarm={!!visit.watch.guard}>
        {visit.watch.held?<button onClick={()=>enter("justice")}>正在羁押 · 回卫所</button>:visit.watch.guard?<><b>{visit.watch.guard} · {watchYears(visit.watch.guard)} 拦路盘查</b>
          <span>「刚才那声响，怎么回事？」</span>
          <button disabled={blocked} onClick={()=>void perform("showPapers")}>接受查验 · 赃物与悬赏会暴露</button>
          <button disabled={blocked} onClick={()=>void perform("runWatch")}>趁隙逃离 · 失败收押</button>
          <button disabled={blocked} onClick={()=>void perform("giveUp")}>随差役投案</button></>:<>
          {visit.watch.patrol.map(name=><button key={name} disabled={blocked} onClick={()=>void perform("watchAsk",{target:name})}>巡夜 · {name} · {watchYears(name)}</button>)}
          {visit.watch.wanderer&&<button disabled={blocked} onClick={()=>void perform("watchAsk",{target:visit.watch.wanderer})}>夜游 · {visit.watch.wanderer} · {watchYears(visit.watch.wanderer)} · 探听</button>}
          {venue!=="blackmarket"&&visit.watch.hasMask&&isDeepNight(visit.clock.period)&&<button disabled={blocked} onClick={()=>void perform("wearMask")}>{visit.watch.masked?"摘下":"戴上"}面具</button>}
          {isDeepNight(visit.clock.period)&&<span>动静 <meter min={0} max={5} low={2} high={3} optimum={0} value={visit.watch.noise}/> {visit.watch.noise>=3?"惊街":visit.watch.noise?"有响动":"无声"}</span>}
          {!!visit.watch.flower.length&&<><input value={bloom} maxLength={60} placeholder="窗前留花笺…" onChange={e=>setBloom(e.target.value)}/>{visit.watch.flower.map(target=><button key={target} disabled={blocked||!bloom.trim()} onClick={()=>void perform("leaveBloom",{target,text:bloom})}>留笺邀约 · {target} · {watchYears(target)}</button>)}</>}
        </>}</div>}
      {!visit&&err&&<div role="alert" className="stage-load-error">{err} <button onClick={()=>void load()}>重新读取城镇</button></div>}
      <div className="fv-body">
        <section className="fv-view">
          {venue==="palace"?<PalaceScenery room={room} night={light==="night"}/>:<img className="ts-bg-img" key={key+curBg} src={curBg} alt={place} onError={()=>{if(interior)setFailedRoom(interior)}} />}
          {stage && visit && v && <TownStage key={key} x={visit} cards={localCards} me={pcCard} party={data?.partyMembers||[]}
            busy={blocked} enter={enter} place={place} error={err} notice={notice} still={!!site&&curBg===fallbackBg}
            draft={drafts.current.get(key)||""} saveDraft={text=>drafts.current.set(key,text)}
            submit={submitScene}
            markers={stageMarkers}
            onTriggerMarker={(m)=>{
              setDismissedMarkers(prev=>prev.includes(m.id)?prev:[...prev,m.id]);
              void perform(m.op);
            }}
            onDismissMarker={(id)=>setDismissedMarkers(prev=>prev.includes(id)?prev:[...prev,id])}
            onInteract={onInteract ? (name) => onInteract(name, visit.people) : undefined}
            onOpenChat={onOpenChat}
            roomAct={inBedroom ? performChecked : undefined}
            onService={inBedroom && (venue==="inn" || hasRain) ? ()=>showService(roomId) : undefined}
            selected={selectedGuest} select={selectGuest} talk={(name,draft)=>{
              const current=drafts.current.get(key)?.trim()||"";
              setTalkTarget(name||null);setTargetName(name);setLiveStage("");
              setDraftSeed(draft&&!current.includes(draft)?[current,draft].filter(Boolean).join("\n"):current);
              setReading(true);
            }}
            actions={<fieldset disabled={blocked} className="stage-actions">
              {inWorkshop && !restriction && !visit.entry.outside && !visit.closed && (room==="cloth"||room==="sword") && <FieldVisitors key={shopKey} sessionId={sessionId} counter={room}/>}
              {inWorkshop&&focus&&<button disabled={!!restriction} onClick={()=>setWorkshop(shopKey)}>{room==="sword"?"锻造坊":"制衣坊"}<small>托师傅包办 · 查报价 · 选图样亲制</small></button>}
              {visit.palace&&<PalaceActions x={visit} act={performChecked} busy={blocked} appeal={appeal} error={err} currency={nightProps.currency} talk={(name,draft)=>{
                if(!visit.people.includes(name)||visit.sleeping.includes(name)||visit.palace?.hidden)return;
                const current=drafts.current.get(key)?.trim()||"";
                setTalkTarget(name);setTargetName(name);setLiveStage("");
                setDraftSeed(draft&&!current.includes(draft)?[current,draft].filter(Boolean).join("\n"):current);
                setReading(true);
              }}/>}
              {visit.choices.filter(c=>!inBedroom || !c.target || !visit.people.includes(c.target)).map(c=><button key={c.id+"-"+c.target} data-op={c.id} onClick={()=>void perform(c.id,{target:c.target})}>
                  {c.label}<small>{c.hint}{c.cost?" · 耗 "+c.cost:""}</small>
                </button>)}
              {focus&&<>
                {venue==="market"&&room==="board"&&!restriction&&<SectLand sessionId={sessionId} town disabled={blocked}/>}
                {venue==="market"&&room==="board"&&<button onClick={()=>setTasksOpen(true)}>翻阅告示，挑一份委托 ›</button>}
                {venue==="arena"&&["stand","ring","box"].includes(room)&&<button onClick={()=>setArenaOpen(true)}>{room==="ring"?"上擂台挑战":room==="box"?"查看场次与下注":"看一场比武"} ›</button>}
                {activeShop&&<button onClick={()=>setMarketTab(activeShop)}>查看{venue==="erotic-shop"?"幽阁":visit.doors.find(d=>d.id===room)?.name}货架与交易 ›</button>}
                {(activeShop||venue==="arena")&&<button onClick={()=>activeShop?setShopsOpen(true):setArenaLifeOpen(true)}>查{site?.title||"此处"}的短工与委托 ›</button>}
                {site&&<button className="fv-local-ask" title={site.ask} onClick={()=>{
                  const previous=drafts.current.get(key)?.trim()
                  setTalkTarget(null);setTargetName("")
                  setDraftSeed(previous||site.ask)
                  setReading(true)
                }}>就此推演<small>{site.ask}</small></button>}
              </>}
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
                {!rain && venue === "brothel" && !visit.entry.outside && !visit.closed && (
                  <button onClick={() => setBrothelOpen(true)}>
                    青楼 · 人物与经营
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
              {venue==="courtyard"&&visit.own&&<ManuscriptDesk canWrite book={visit.manuscripts} people={visit.people.filter(n=>!visit.sleeping.includes(n)&&n!==visit.city.me)} act={performChecked} busy={blocked} error={err}/>}
              <NightActions {...nightProps} x={visit} act={perform} busy={blocked} roomExtras={inBedroom}/>
            </fieldset>}
            links={<fieldset disabled={blocked}>
                {!!site?.links.length&&<div className="fv-local-links">
                  <b>顺路可办</b>
                  {site.links.map(l=><button key={l.code+l.item} disabled={l.shut}
                    onClick={()=>enter(l.venue,l.room,l.zone)}>{l.place}{l.shut?" · 已打烊":" ›"}
                    <small>{l.held?"携带":"可取"}{l.item} · {l.label}{l.need?"（需"+l.need+"）":""}</small></button>)}
                </div>}
            </fieldset>}
            company={<>
              <div className="stage-index">
                <b>此处 {visit.people.length} 人</b>
                <button onClick={()=>setRightPinned(true)}>查全城名册 ›</button>
              </div>
              <PartyBar x={visit} party={data?.partyMembers || []} buffs={data?.partyBuffs || []} busy={blocked} act={perform}/>
              <CityCompany sessionId={sessionId} select={selectGuest} x={visit} selected={selectedGuest} busy={blocked} act={perform} talk={name=>{setTalkTarget(name);setTargetName(name);setReading(true)}}/>
              {visit.street&&!v.night.scene&&<TownResidents ageOf={n=>present.find(c=>c.name===n)?.age} street={visit.street} people={visit.city?.rows} busy={blocked} act={perform} open={requestCharacterCard}
                enter={(venue,room)=>void perform("enter",{venue,room})}
                talk={(name,draft)=>{setTalkTarget(name);setTargetName(name);setDraftSeed(draft||"");setReading(true)}}/>}
            </>}
            kit={<>
              {!visit.palace?.hidden&&!visit.entry.infiltrated&&!!visit.manuscripts?.records.length&&<ManuscriptDesk book={visit.manuscripts} people={visit.people.filter(n=>!visit.sleeping.includes(n)&&n!==visit.city.me)} act={performChecked} busy={blocked} error={err}/>}
              {((visit.manuscripts?.paper||0)>0||visit.manuscripts?.inkstone)&&<p>随身文具　纸 {visit.manuscripts.paper} 张　{visit.manuscripts.inkstone?"砚台一方":"未带砚台"}</p>}
              {!visit.roomItems?.length&&!visit.manuscripts?.paper&&!visit.manuscripts?.inkstone&&!visit.manuscripts?.records.some(m=>m.mine)&&<p>行囊尚空。可到商铺购入物件，或在各处办事收集。</p>}
              <TownKitPanel bag={Object.fromEntries((visit?.roomItems || []).map((k) => [k, 1]))}/>
              <p>木料 {v.supply} · 存款 {v.deposit} · 托管 {v.escrow}</p>
            </>}
            journey={<fieldset disabled={blocked} className="stage-journey sj-grid">
                <div className="sj-row sj-top">
                  <div className="sj-clock">
                    <span className="sj-dot" aria-hidden="true" />
                    <b>{visit.time.replace(/\s*·\s*\d+\s*行动/g, "")}</b>
                  </div>
                  <div className="sj-actions">
                    <button type="button" onClick={() => void perform("wait")}>下一时段</button>
                    <button
                      type="button"
                      className="sj-accent"
                      onClick={() =>
                        void perform(isDeepNight(visit.clock.period) ? "dawn" : "night")
                      }
                    >
                      {isDeepNight(visit.clock.period) ? "等到天亮" : "等到夜里"}
                    </button>
                    <button type="button" onClick={() => setCapsOpen(true)}>往事记录</button>
                  </div>
                </div>
                <div className="sj-status-bar" aria-label="随身状态栏">
                  <span className="sj-pill">木料 <b>{v.supply}</b></span>
                  <span className="sj-pill">存款 <b>{v.deposit}</b></span>
                  <span className="sj-pill">托管 <b>{v.escrow}</b></span>
                  <span className="sj-pill">见闻 <b>{v.tokens.length}</b></span>
                  <span className="sj-pill">行装 <b>{visit.roomItems?.length ?? 0}</b></span>
                </div>
                <div className="sj-row sj-goal">
                  <button
                    type="button"
                    className="sj-goal-btn"
                    onClick={() => enter(visit.goal.venue, visit.goal.room)}
                  >
                    <b>{visit.goal.label}</b>
                    <small>前往{visit.goal.name} ›</small>
                  </button>
                  <details className="sj-more">
                    <summary>其他去处</summary>
                    <div className="sj-more-list">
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
                            type="button"
                            key={a.label}
                            onClick={() => {
                              runAction(a);
                              if (a.fill) setReading(true);
                            }}
                          >
                            {a.label}
                          </button>
                        ))}
                    </div>
                  </details>
                </div>
                {visit.clue && <p className="sj-clue">{visit.clue}</p>}
            </fieldset>}
          />}
          {rain && !v?.night.scene && <RainStage {...rain}/>}
          {innDesk && <InnStage {...innDesk}/>}
          {justiceDesk && <JusticeStage {...justiceDesk}/>}
          <div className="fv-lead" hidden={stage || !!v?.night.scene || !!rain || !!innDesk || !!justiceDesk}>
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
          <div className={"fv-story"+(royalSpeaker?" "+royalStyles.dialogue:"")} hidden={!reading}>
            {royalSpeaker&&<figure className={royalStyles.speaker}><img alt={royalSpeaker.name} src={royalSpeaker.src}/><figcaption>{royalSpeaker.name}<small>{royalSpeaker.role}</small></figcaption></figure>}
            <ScenePlayBar
              key={liveStage||key}
              sessionId={sessionId}
              sagaId={(data as { sagaId?: string } | null)?.sagaId}
              variant="stage"
              tone="dark"
              sceneTime={visit?.time}
              roomRounds={visit?.roomRounds}
              sceneHint={visit?.entry.infiltrated?"已潜入，留意周围动静。":visit?.entry.outside?"还在门前。点门前行动可观察、敲门或潜入。":visit?.closed ? "门已落闩。可在门外等候，或沿街探听。" : visit?.roomHint}
              scenePeople={visit?.people.length ? "眼前 · " + present.map(p=>p.name+" · "+ageMark(p.age)+(p.sleeping?"（已睡）":"")).join("、") : "近处暂无人声"}
              backdropImage={curBg}
              townScene
              sceneLabel={place}
              onBusyChange={setWriting}
              onDraftChange={(d) => drafts.current.set(key, d)}
              quickPeople={present.filter(c=>!c.sleeping).map((c) => ({
                name: c.name,
                avatarUrl: c.src,
                title: c.role, age:c.age,
              }))}
              talkTarget={
                talkTarget && present.some((c) => !c.sleeping && c.name === talkTarget)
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
              onSceneCommand={(text,target)=>inBedroom ? undefined :
                command.run(text,data?.me||"",present.filter(p=>!p.sleeping).map(p=>p.name),target)}
              submittedAction={sentRain}
              defaultDraft={draftSeed || drafts.current.get(key) || ""}
              onTurnDone={() => {
                setLiveStage(current=>current||key);
                setNotice("");setTalkTarget(null);
                const pending=workshopSubmission.current;
                const inScene=pending?.scene===key;
                if(inScene){
                  workshopSubmission.current=null;
                  if(drafts.current.get(key)?.trim()===pending.idea && workshopDrafts.current.get(pending.shop)?.trim()===pending.idea){
                    workshopDrafts.current.delete(pending.shop);
                  }
                }
                const previous=inScene && pending.previous.trim()!==pending.idea?pending.previous:"";
                drafts.current.set(key,previous);
                setDraftSeed(previous);
                void load();
                notifyLedgerChanged("market");
              }}
            />
          </div>
          {!reading && visit && v?.night.scene && <NightSequence {...nightProps} sessionId={sessionId} x={visit} act={perform} busy={blocked}
          onInteract={onInteract ? (name) => onInteract(name, Array.from(new Set([...(visit.people || []), ...(visit.residents || []).map(r => r.name)]))) : undefined}
          onFreePlay={(draft, target) => {
            setLiveStage("");
            setTalkTarget(target || null);
            setTargetName(target || "");
            setDraftSeed(draft);
            setReading(true);
          }}/>}
        </section>
        {reading&&<aside className="fv-side"><div className={inWorkshop&&focus?"fv-switch "+benchStyles.sceneLinks:"fv-switch"}>
          <button aria-label={visit?.entry.outside?"门前行动":"现场行动"} disabled={blocked} onClick={()=>setReading(false)}>{inWorkshop&&focus?"现场":visit?.entry.outside?"门前行动":"现场行动"}</button>
          {inWorkshop&&focus&&<button disabled={blocked||!!sentRain||!!restriction} onClick={()=>setWorkshop(shopKey)}
            aria-label={room==="sword"?"回锻造坊看报价":"回制衣坊看报价"}>看报价</button>}
        </div></aside>}
        {visit&&v?.night.scene&&!reading&&err&&<div role="alert" className="stage-night-error">{err}</div>}
        {rain && <RainMenu key={key} {...rain}/>}
        {innDesk && <InnCast key={key} x={innDesk.x} selected={innDesk.selected} select={innDesk.select} talk={innDesk.talk} busy={innDesk.busy} avatars={innDesk.avatars}/>}
      </div>
      {rightPinned && stage && <div className="ts-right-dock is-pinned">
        <aside className="ts-right is-autohide" aria-label="人物">
          <button type="button" className="ts-pin-btn" onClick={()=>setRightPinned(false)}>收起名册 ×</button>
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
                <strong>{pcCard.name} · {ageMark(pcCard.age)}</strong>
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
                <small>{activeNpc.role || activeNpc.title} · {ageMark(activeNpc.age)}</small>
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
                      {c.name} · {ageMark(c.age)}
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
                          <b>{c.name} · {ageMark(c.age)}</b>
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
      </div>}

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
                  setTasksOpen(false);setTowerTask(undefined);
                  void load();
                }}
              >
                返回 ✕
              </button>
            </div>
            <div className="ts-tasks-body">
              <TaskPanel
                initialTaskId={towerTask}
                sessionId={sessionId}
                sagaId={data?.sagaId}
                onClose={() => {
                  setTasksOpen(false);setTowerTask(undefined);
                  void load();
                }}
                onAct={() => {
                  setTasksOpen(false);setTowerTask(undefined);
                  void load();
                }}
              />
            </div>
          </div>
        </div>
      )}

      {arenaOpen && (
        <ArenaDrawer backdrop={curBg}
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
          intent={rainIntent}
          initialRoom={rainIntent ? room || "hall" : room}
          sessionId={sessionId}
          onClose={() => {
            setRainIntent(undefined);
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