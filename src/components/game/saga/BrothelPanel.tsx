"use client";
import {onLedgerChanged} from "@/core/game/ledger-bus";
import { CaptiveCounter } from "./CaptiveCounter";

import { formatCalendarClock, PERIOD_NAMES } from "@/core/game/world-clock";
import {RainDesk, type RainSection} from "./RainDesk";
import { ActionStage3D } from "./ActionStage3D";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { getRestActivity, type RestActivityId } from "@/core/game/rest-activities";
import { getActionSlot,type ActionSlotKey } from "@/core/game/action-model-registry";
import type { RoomSkinPresetId } from "@/core/game/room-skin-kit";

/**
 * BrothelPanel —— 青楼（城镇青楼）舞台面板 · M1 骨架
 *
 * 这一版只做「可进可出 + 九区舞台」：
 *   - 打开即推门进楼（POST op:"enter"，幂等），落在花厅；离楼按钮写下 leave 再关门；
 *   - 左侧九区按钮只做「走过去」（POST op:"move"），不是接客/挂牌的假按钮；
 *   - 中间舞台按分区换名、换底色、换此刻在场的人（真 NPC 种子：九娘、云姑、白蘅、柳眠…）；
 *   - 右栏只读：楼里的老人、账册一览、楼规、近日动静。
 * 想说话、谈价、动手，一律离楼后写进推演话框 —— 由主推演决定人怎么应，不由面板按钮决定。
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import styles from "./BrothelPanel.module.css";

type ZoneTone = "hall" | "warm" | "gold" | "yard" | "bath" | "rest" | "ledger" | "dark" | "quiet";

interface ZoneView {
  id: string;
  name: string;
  glyph: string;
  eyebrow: string;
  blurb: string;
  cue: string;
  tone: ZoneTone;
}

interface PersonView {
  name: string;
  role: string;
  room: string;
  tier?: string;
  motif: string;
  /** 真实角色卡已接通（原系统 saga.characterSheets 里有这个人） */
  fromSheet?: boolean;
  sheetRole?: string;
  sheetLocation?: string;
}

interface BrothelStateView {
  houseName: string;
  entered: boolean;
  enteredRound: number;
  room: string;
  members: Array<{ name: string; tier: string; entry: string; room: string }>;
  projects: Array<{ id: string; name: string; active: boolean; price: number; customer: string }>;
  shifts: Array<{ day: number; period: number; income: number }>;
  ledger: Array<{ amount: number; note: string }>;
  events: Array<{ at: number; round: number; kind: string; text: string }>;
}

interface BrothelView {
  ok: boolean;
  error?: string;
  message?: string;
  me: string;
  round: number;
  periodName: string;
  clock: { day: number; period: number };
  wallet: { amount: number; currency: string };
  house: { name: string; keeper: string };
  state: BrothelStateView;
  zones: ZoneView[];
  people: PersonView[];
  staff: PersonView[];
  counts: { roster: number; activeProjects: number; shifts: number; ledger: number };
  cast?: { realCards: number; total: number };
}

type TalkLine = { role: "me" | "npc" | "sys"; text: string; pending?: boolean };

const TONE_ACCENT: Record<ZoneTone, string> = {
  hall: "#e7b06a",
  warm: "#e39a7c",
  gold: "#f0c96b",
  yard: "#b9c38f",
  bath: "#9fc8cc",
  rest: "#b6a0d6",
  ledger: "#d8b37a",
  dark: "#9aa1b6",
  quiet: "#b5aaaa",
};

const ROOM_STAGE_CONFIG: Record<string, { img: string; caption: string; slot: ActionSlotKey; skin: RoomSkinPresetId }> = {
  hall: { img: "/weaver/ward/56.webp", caption: "花厅 · 红灯迎客", slot: "brothel_tea", skin: "palace_crimson" },
  chamber: { img: "/weaver/ward/hall.webp", caption: "雅间 · 帘内私谈", slot: "embrace_kiss", skin: "wealthy_silk" },
  loft: { img: "/weaver/ward/52.webp", caption: "花阁 · 隔帘听琴", slot: "brothel_qin", skin: "palace_jade" },
  yard: { img: "/weaver/ward/court.webp", caption: "教习院 · 水袖演艺", slot: "brothel_dance", skin: "wealthy_garden" },
  bath: { img: "/weaver/ward/34.webp", caption: "浴房 · 温汤洗尘", slot: "bath_care", skin: "wealthy_garden" },
  room: { img: "/weaver/ward/night/guest.webp", caption: "厢房 · 夜半卧榻", slot: "sleep_tease_wake", skin: "common_inn" },
  ledger: { img: "/weaver/ward/16.webp", caption: "账房 · 算盘私账", slot: "brothel_games", skin: "common_shop" },
  alley: { img: "/weaver/ward/75.webp", caption: "暗巷 · 后门风声", slot: "wall_press", skin: "wealthy_manor" },
  quiet: { img: "/weaver/ward/19.webp", caption: "静室 · 规矩训诫", slot: "bound_struggle", skin: "common_shop" },
};

const ZONE_SKILL_ITEMS: Array<{ key: string; label: string; note: string }> = [
  { key: "qin", label: "琴艺", note: "献艺满意度+" },
  { key: "qi", label: "棋艺", note: "献艺满意度+" },
  { key: "shu", label: "书法", note: "献艺满意度+" },
  { key: "hua", label: "绘画", note: "献艺满意度+" },
  { key: "service", label: "侍奉", note: "接客实收+" },
  { key: "poem", label: "花魁诗词", note: "讨喜度+" },
  { key: "song", label: "歌赋", note: "点曲打赏+" },
];

const ZONE_REST_MAP: Record<string, RestActivityId[]> = {
  bath: ["warm_bath"],
  room: ["pillow_talk", "tuck_in"],
  loft: ["tea_nap"],
  quiet: ["aftercare_hug"],
  hall: ["window_doze"],
  chamber: ["pillow_talk", "window_doze"],
  ledger: ["window_doze"],
};

const ENTRY_LABEL: Record<string, string> = {
  knockout: "被掳",
  drugged: "迷晕",
  tricked: "骗入",
  willing: "自愿",
  bought: "买入",
  sold: "被卖",
  debt: "抵债",
};

export type RainIntent = { action: RainSection | "talk"; name?: string };
export function BrothelPanel({ sessionId, initialRoom, intent, onClose }: { intent?: RainIntent; initialRoom?:string; sessionId: string; onClose: () => void }) {
  const [view, setView] = useState<BrothelView | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [flash, setFlash] = useState("");
  const booted = useRef(false);
  /** 正在跟哪位驻场人说话（走后端 /api/game/world/chat：真角色卡 + 记忆现写回复） */
  const [talkWith, setTalkWith] = useState<string | null>(null);
  const [showZone3D, setShowZone3D] = useState(false);
  const [zoneSlotOverride, setZoneSlotOverride] = useState<{ room: string; slot: ActionSlotKey; skin?: RoomSkinPresetId; phase?: "slow" | "fast" | "climax"; actor?: string } | null>(null);
  const [rainData, setRainData] = useState<Record<string, any> | null>(null);
  const [zoneBusy, setZoneBusy] = useState(false);
  const [zoneNotice, setZoneNotice] = useState("");
  const [alleyTarget, setAlleyTarget] = useState("");
  const [restChoice, setRestChoice] = useState<Record<string, string>>({});
  const [restPartner, setRestPartner] = useState("");

  useEffect(()=>{
    let request:AbortController | undefined;
    const off=onLedgerChanged(change=>{
      if(change?.name!=="captive-sale")return;
      request?.abort();
      const ctl=request=new AbortController();
      fetch("/api/game/world/brothel?"+new URLSearchParams({sessionId}),{cache:"no-store",signal:ctl.signal})
        .then(r=>r.ok?r.json():null)
        .then((g:BrothelView|null)=>{
          if(g?.ok && !ctl.signal.aborted)setView(old=>old?{...old,wallet:g.wallet,clock:g.clock,periodName:g.periodName}:old);
        }).catch(()=>{if(!ctl.signal.aborted)setErr("请重新查看钱囊。")});
    });
    return ()=>{request?.abort();off()};
  },[sessionId]);

  const syncRain = useCallback(async () => {
    try {
      const r = await fetch(`/api/game/world/rain?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
      if (r.ok) {
        const j = await r.json();
        setRainData(j);
      }
    } catch {
      /* 静默跳过 */
    }
  }, [sessionId]);

  useEffect(() => {
    void syncRain();
  }, [syncRain]);

  const callRainOp = useCallback(
    async (
      op: string,
      extra: Record<string, any> = {},
      stageLink?: { slot: ActionSlotKey; skin?: RoomSkinPresetId; phase?: "slow" | "fast" | "climax"; actor?: string },
    ) => {
      if (zoneBusy) return;
      setZoneBusy(true);
      setZoneNotice("");
      try {
        const check = await fetch(`/api/game/world/rain?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
        const latest = check.ok ? await check.json() : rainData;
        const r = await fetch("/api/game/world/rain", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId,
            op,
            rev: latest?.rev,
            id: extra.id ?? `${Date.now()}`,
            ...extra,
          }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) {
          setZoneNotice(String(j?.error || "此刻无法完成此操作。"));
          return;
        }
        setRainData(j);
        setZoneNotice(String(j?.message || "已办妥。"));
        if (stageLink) {
          setZoneSlotOverride({ room: view?.state.room || "hall", ...stageLink });
          setShowZone3D(true);
        }
        setView((prev) =>
          prev
            ? {
                ...prev,
                clock: j.clock || prev.clock,
                periodName: j.clock ? (PERIOD_NAMES[j.clock.period] || prev.periodName) : prev.periodName,
                wallet: { ...prev.wallet, amount: typeof j.balance === "number" ? j.balance : prev.wallet.amount },
              }
            : prev,
        );
      } catch {
        setZoneNotice("网络不稳，请稍后再试。");
      } finally {
        setZoneBusy(false);
      }
    },
    [sessionId, rainData, zoneBusy, view?.state.room],
  );
  const [talkLines, setTalkLines] = useState<TalkLine[]>([]);
  const [talkInput, setTalkInput] = useState("");
  const [talking, setTalking] = useState(false);
  const talkInputRef = useRef<HTMLTextAreaElement | null>(null);
  const talkLogRef = useRef<HTMLDivElement | null>(null);

  const call = useCallback(
    async (payload: { op: string; room?: string }, quiet = false): Promise<BrothelView | null> => {
      setBusy(true);
      try {
        const r = await fetch("/api/game/world/brothel", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sessionId, ...payload }),
        });
        const j = (await r.json().catch(() => ({}))) as BrothelView;
        if (!r.ok || !j?.ok) {
          if (!quiet) setErr(j?.error || "楼里一时没应声。");
          return null;
        }
        setView(j);
        setErr("");
        if (j.message) setFlash(j.message);
        return j;
      } catch {
        if (!quiet) setErr("网络不稳，青楼一时没应声。");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [sessionId],
  );

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    void (async () => {
      const j = await call({ op: "enter" }, !intent);
      if(!j && intent) return;
      if(j){if(initialRoom&&j.state.room!==initialRoom)await call({op:"move",room:initialRoom});return}
      // 进楼接口不顺时退回只读，不至于让面板空着
      try {
        const r = await fetch(`/api/game/world/brothel?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
        const g = (await r.json().catch(() => ({}))) as BrothelView;
        if (r.ok && g?.ok) {
          setView(g);
          setErr("");
        } else {
          setErr(g?.error || "推不开青楼的门。");
        }
      } catch {
        setErr("推不开青楼的门。");
      }
    })();
  }, [call, sessionId,initialRoom,intent]);

  const leave = useCallback(async () => {
    if (busy) return;
    try {
      const pending=await fetch("/api/game/world/rain?sessionId="+encodeURIComponent(sessionId),{cache:"no-store"});
      if(pending.ok&&(await pending.json()).seat){setErr("还有一席未散。请从「花名册 · 挂牌」结账或提前散席。");return}
    } catch { setErr("暂时无法核对席位，请稍后再试。");return }
    await call({ op: "leave" }, true);
    onClose();
  }, [busy, call, onClose,sessionId]);

  const move = useCallback(
    (room: string) => {
      if (busy || !view) return;
      if (view.state.room === room) return;
      void call({ op: "move", room });
    },
    [busy, call, view],
  );

  useEffect(() => {
    const el = talkLogRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [talkLines, talking]);

  const openTalk = useCallback((p: PersonView) => {
    setTalkWith(p.name);
    setTalkLines([
      { role: "sys", text: `你走到${p.name}面前。${p.name}抬眼看你——想问什么、想谈什么，直接开口。旁的事，${p.name}未必知道；知道的，也未必肯全说。` },
    ]);
    setTalkInput("");
    setTimeout(() => talkInputRef.current?.focus(), 60);
  }, []);

  const ready = !!view?.state.entered && (!initialRoom || view.state.room === initialRoom);
  useEffect(() => {
    if(!ready || intent?.action!=="talk" || !view) return;
    const person = view.people.find(p=>p.name===intent.name);
    if(person) openTalk(person);
    else setErr("此人已不在房内。");
  }, [ready, intent, view, openTalk]);

  const closeTalk = useCallback(() => {
    if (talking) return;
    if(intent) onClose();
    setTalkWith(null);
    setTalkLines([]);
    setTalkInput("");
  }, [talking, intent, onClose]);

  const sendTalk = useCallback(async () => {
    const text = talkInput.trim();
    const who = talkWith;
    if (!text || !who || talking) return;
    setTalkInput("");
    setTalking(true);
    setTalkLines((prev) => [...prev, { role: "me", text }]);
    let reply = "";
    const pushToken = (t: string) => {
      reply += t;
      setTalkLines((prev) => {
        const next = prev.slice();
        const last = next[next.length - 1];
        if (last && last.role === "npc" && last.pending) {
          next[next.length - 1] = { role: "npc", text: reply, pending: true };
        } else {
          next.push({ role: "npc", text: reply, pending: true });
        }
        return next;
      });
    };
    const say = (t: string) => setTalkLines((prev) => [...prev, { role: "sys", text: t }]);
    try {
      const res = await fetch("/api/game/world/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId, with: who, text }),
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        throw new Error(String((j as any)?.error || `她一时没有应声（${res.status}）。`));
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let cut = buf.indexOf("\n\n");
        while (cut >= 0) {
          const chunk = buf.slice(0, cut);
          buf = buf.slice(cut + 2);
          for (const line of chunk.split("\n")) {
            if (!line.startsWith("data:")) continue;
            let ev: any;
            try {
              ev = JSON.parse(line.slice(5).trim());
            } catch {
              continue;
            }
            if (ev?.type === "token" && ev.content) pushToken(String(ev.content));
            else if (ev?.type === "silent") say(`${ev.from || who}没有接话：${ev.reason || "此刻不方便"}。`);
            else if (ev?.type === "warn" && ev.content) say(String(ev.content));
            else if (ev?.type === "letter") say(String(ev.notice || "信已寄出。"));
          }
          cut = buf.indexOf("\n\n");
        }
      }
      setTalkLines((prev) => {
        const next = prev.map((l) => (l.pending ? ({ role: l.role, text: l.text } as TalkLine) : l));
        if (!reply) next.push({ role: "sys", text: `${who}只是看了你一眼，没有接话。` });
        return next;
      });
    } catch (e: any) {
      setTalkLines((prev) => [
        ...prev.map((l) => (l.pending ? ({ role: l.role, text: l.text } as TalkLine) : l)),
        { role: "sys", text: String(e?.message || "传音断了，她没听清。") },
      ]);
    } finally {
      setTalking(false);
    }
  }, [sessionId, talkInput, talkWith, talking]);

  const room = view?.zones.find((z) => z.id === view.state.room) || view?.zones[0];
  const accent = room ? TONE_ACCENT[room.tone] || "#e7b06a" : "#e7b06a";
  const shellStyle = { "--accent": accent, "--accent-soft": `${accent}26` } as CSSProperties;
  const zones = view?.zones || [];
  const currentRoom = view?.state.room || "";

  if (intent && ready && intent.action!=="talk") {
    return <RainDesk house sessionId={sessionId} initialSection={intent.action} focus={intent.name} onExit={onClose}/>;
  }
  const node = (
    <div className={styles.overlay} style={{zIndex: 1850,...(intent?{background:"rgba(14, 10, 11, .5)",alignItems:"center"}:{})}} role="dialog" aria-modal="true" aria-label="青楼">
      {intent && !talkWith && <div className={styles.talkBox} role="status">
        <div className={styles.talkHead}>{err || "正在引座…"}{err && <button className={styles.talkClose} onClick={onClose}>返回</button>}</div>
      </div>}
      {!intent && <div className={styles.shell} style={shellStyle} data-testid="brothel-panel">
        <header className={styles.top}>
          <div className={styles.brand}>
            <span className={styles.plaque} aria-hidden="true">楼</span>
            <div className={styles.brandText}>
              <h2 className={styles.title}>青楼</h2>
              <p className={styles.subtitle}>{view ? `${room?.name || "花厅"} · ${room?.eyebrow || "前厅 · 迎客"}` : "红灯 · 花厅"}</p>
            </div>
          </div>
          <div className={styles.meta}>
            {view ? (
              <>
                <span>第 {view.round} 轮</span>
                <span className={styles.dot}>·</span>
                <span>{formatCalendarClock(view.clock)}</span>
                <span className={styles.dot}>·</span>
                <span>钱囊 {view.wallet.amount.toLocaleString("zh-CN")} {view.wallet.currency}</span>
              </>
            ) : (
              <span>正在推门……</span>
            )}
          </div>
          <RainDesk house sessionId={sessionId} onExit={onClose} onSync={v=>setView(prev=>prev?{...prev,clock:v.clock,periodName:PERIOD_NAMES[v.clock.period]||prev.periodName,wallet:{...prev.wallet,amount:v.balance}}:prev)}/>
          <button type="button" className={styles.leaveBtn} onClick={() => void leave()} disabled={busy} data-action="leave-brothel">
            离楼 ✕
          </button>
        </header>

        <div className={styles.body}>
          <nav className={styles.rail} aria-label="青楼九区">
            <div className={styles.railHead}>
              <span>楼内九区</span>
              <small>想走动，点区名</small>
            </div>
            {zones.map((z) => {
              const on = currentRoom === z.id;
              return (
                <button
                  key={z.id}
                  type="button"
                  className={`${styles.zoneBtn}${on ? ` ${styles.zoneOn}` : ""}`}
                  aria-current={on ? "page" : undefined}
                  disabled={busy || !view}
                  onClick={() => move(z.id)}
                  data-room={z.id}
                >
                  <span
                    className={styles.zoneGlyph}
                    style={{
                      backgroundImage: `linear-gradient(180deg, rgba(16,8,9,.28), rgba(16,8,9,.72)), url("${(ROOM_STAGE_CONFIG[z.id] || ROOM_STAGE_CONFIG.hall).img}")`,
                      backgroundSize: "cover",
                      backgroundPosition: "center",
                    }}
                    aria-hidden="true"
                  >{z.glyph}</span>
                  <span className={styles.zoneText}>
                    <b>{z.name}</b>
                    <small>{z.eyebrow}</small>
                  </span>
                </button>
              );
            })}
          </nav>

          <main className={styles.stage} data-room={view?.state.room || "hall"}>
            {err && <div className={styles.error} role="alert">{err}</div>}
            {flash && <div className={styles.flash} role="status" aria-live="polite">{flash}</div>}
            {!view ? (
              !err && <div className={styles.loading}>红灯笼在檐下轻轻晃。推门进去，花厅就在眼前。</div>
            ) : (
              <>
                {(() => {
                  const cfg = ROOM_STAGE_CONFIG[room?.id || "hall"] || ROOM_STAGE_CONFIG.hall;
                  return (
                    <>
                      <div
                        className={styles.scene}
                        style={{ backgroundImage: `linear-gradient(180deg, rgba(14,8,9,.22), rgba(14,8,9,.78)), url("${cfg.img}")` }}
                        role="img"
                        aria-label={`青楼${room?.name || "花厅"}实景`}
                      >
                        <button
                          type="button"
                          className={styles.zone3dToggle}
                          aria-pressed={showZone3D}
                          data-action="toggle-brothel-3d"
                          onClick={() => setShowZone3D((v) => !v)}
                        >
                          {showZone3D ? "收起 3D 现场" : "展开 3D 现场"}
                        </button>
                        <span className={styles.sceneCaption} aria-hidden="true">
                          <b>{cfg.caption}</b>
                          <small>青楼 · {room?.name || "花厅"}</small>
                        </span>
                      </div>
                      {showZone3D && (() => {
                        const overrideHere = zoneSlotOverride?.room === currentRoom ? zoneSlotOverride : null;
                        const selected=overrideHere?.actor?.split(" · ").at(-1);
                        const guest=view.people.find(p=>p.name===selected)??view.people.find(p=>p.room===currentRoom);
                        const player={name:view.me};
                        const lead=selected==="你"||currentRoom==="yard"||!guest?player:guest;
                        const partner=lead===guest?player:guest;
                        const slot=overrideHere?.slot||cfg.slot;
                        const roles=[{name:lead.name}];
                        if(getActionSlot(slot).participants===2){
                          if(!partner||partner.name===lead.name)return null;
                          roles.push({name:partner.name});
                        }
                        return (
                          <div className={styles.zone3dWrap}>
                            <ActionStage3D
                              actionSlot={slot}
                              phase={overrideHere?.phase || "slow"}
                              skinId={overrideHere?.skin || cfg.skin}
                              roles={roles}
                              actorNames={roles.map(role=>role.name).join(" · ")}
                              stageHeight={460}
                              showSkinPicker
                            />
                          </div>
                        );
                      })()}
                    </>
                  );
                })()}

                {/* 九区真实功能坞：一区一活 */}
                <section className={styles.zoneFuncBox} aria-label="本区事务">
                  <div className={styles.secHead}>
                    <h3>本区事务 · {room?.name || "花厅"}</h3>
                    <small>
                      体力 {rainData?.actor?.stamina ?? "--"}/100
                    </small>
                  </div>
                  {currentRoom === "hall" && <CaptiveCounter key={sessionId} sessionId={sessionId} disabled={busy || zoneBusy}/>}
                  {zoneNotice && (
                    <div className={styles.zoneNotice} role="status">
                      {zoneNotice}
                    </div>
                  )}

                  {currentRoom === "yard" && (
                    <div className={styles.skillGrid}>
                      {ZONE_SKILL_ITEMS.map((sk) => {
                        const info = rainData?.qinglou?.skills?.[sk.key] || { lv: 1, xp: 0, next: 20 };
                        return (
                          <button
                            key={sk.key}
                            type="button"
                            className={styles.skillBtn}
                            disabled={zoneBusy}
                            onClick={() =>
                              void callRainOp(
                                "qinglou_practice",
                                { name: sk.key, id: `yard_${sk.key}_${Date.now()}` },
                                { slot: sk.key === "service" ? "brothel_tea" : "brothel_qin", phase: "fast", actor: `${room?.name || "教习院"} · ${sk.label}` },
                              )
                            }
                          >
                            <span className={styles.skillTop}>
                              <b>{sk.label}</b>
                              <em>Lv.{info.lv}</em>
                            </span>
                            <small>
                              {sk.note} · 经验 {info.xp}/{info.next}（体力−6）
                            </small>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {currentRoom === "alley" && (
                    <div className={styles.alleyWrap}>
                      <div className={styles.alleyRow}>
                        <input
                          className={styles.alleyInput}
                          value={alleyTarget}
                          onChange={(e) => setAlleyTarget(e.target.value)}
                          placeholder="输入巷内人名（如 铁牛 / 灰衣客）"
                          aria-label="暗巷目标人名"
                        />
                        <button
                          type="button"
                          className={styles.funcBtn}
                          disabled={zoneBusy}
                          onClick={() => void callRainOp("qinglou_visitors")}
                        >
                          打探巷口来客
                        </button>
                        <button
                          type="button"
                          className={styles.funcBtnDanger}
                          disabled={zoneBusy || !alleyTarget.trim()}
                          onClick={() => void callRainOp("qinglou_rob_money", { name: alleyTarget.trim(), id: `robm_${Date.now()}` })}
                        >
                          暗巷劫财
                        </button>
                        <button
                          type="button"
                          className={styles.funcBtnDanger}
                          disabled={zoneBusy || !alleyTarget.trim()}
                          onClick={() =>
                            void callRainOp(
                              "qinglou_rob_color",
                              { name: alleyTarget.trim(), id: `robc_${Date.now()}` },
                              { slot: "wall_press", phase: "fast", actor: alleyTarget.trim() },
                            )
                          }
                        >
                          强行亲近
                        </button>
                        <button
                          type="button"
                          className={styles.funcBtn}
                          disabled={zoneBusy || !alleyTarget.trim()}
                          onClick={() =>
                            void callRainOp(
                              "qinglou_together",
                              { name: alleyTarget.trim(), id: `tog_${Date.now()}` },
                              { slot: "wall_press", phase: "slow", actor: alleyTarget.trim() },
                            )
                          }
                        >
                          带人赴暗巷
                        </button>
                      </div>
                    </div>
                  )}

                  {ZONE_REST_MAP[currentRoom] && (
                    <div className={styles.restQuickList}>
                      <div className={styles.restQuickBar}>
                        <label>
                          共憩伴侣{" "}
                          <select
                            className={styles.alleyInput}
                            value={restPartner}
                            onChange={(e) => setRestPartner(e.target.value)}
                          >
                            <option value="">独处（或选在场人）</option>
                            {view.staff.map((s) => (
                              <option key={s.name} value={s.name}>
                                {s.name}（{s.role}）
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className={styles.restQuickGrid}>
                        {ZONE_REST_MAP[currentRoom].map((actId) => {
                          const act = getRestActivity(actId);
                          const chosen = restChoice[actId] || act.choices[0].id;
                          const needPartner = act.needsPartner && !restPartner;
                          return (
                            <div key={actId} className={styles.restQuickCard}>
                              <div className={styles.skillTop}>
                                <b>{act.glyph} · {act.label}</b>
                                <small>{act.rewardTags[0]}</small>
                              </div>
                              <p className={styles.restQuickDesc}>{act.tagline}</p>
                              <div className={styles.choicePills}>
                                {act.choices.map((c) => (
                                  <button
                                    key={c.id}
                                    type="button"
                                    aria-pressed={chosen === c.id}
                                    title={c.hint}
                                    onClick={() => setRestChoice((prev) => ({ ...prev, [actId]: c.id }))}
                                  >
                                    {c.label}
                                  </button>
                                ))}
                              </div>
                              <button
                                type="button"
                                className={styles.funcBtnPrimary}
                                disabled={zoneBusy || needPartner}
                                onClick={() =>
                                  void callRainOp(
                                    "rest_activity",
                                    {
                                      id: actId,
                                      name: restPartner,
                                      choice: chosen,
                                    },
                                    {
                                      slot: act.actionSlot,
                                      skin: act.skinId,
                                      phase: chosen === "tease" || chosen === "kiss_quiet" ? "fast" : "slow",
                                      actor: restPartner ? `你 · ${restPartner}` : "你",
                                    },
                                  )
                                }
                              >
                                {needPartner ? "先选共憩伴侣" : `就这样做 · ${act.choices.find((c) => c.id === chosen)?.label || ""}`}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
                <div className={styles.stageHead}>
                  <span className={styles.glyph} aria-hidden="true">{room?.glyph || "厅"}</span>
                  <div>
                    <div className={styles.eyebrow}>{room?.eyebrow || ""}</div>
                    <h1 className={styles.roomName}>{room?.name || "花厅"}</h1>
                  </div>
                </div>
                <p className={styles.blurb}>{room?.blurb || ""}</p>
                <div className={styles.cue}>
                  <span>此处可做</span>
                  {room?.cue || ""}
                </div>

                <section className={styles.peopleBox} aria-label="此刻在这一区的人">
                  <div className={styles.secHead}>
                    <h3>此刻在这间屋里</h3>
                    <small>{view.people.length} 人</small>
                  </div>
                  {view.people.length === 0 ? (
                    <div className={styles.noneYet}>这间屋子此刻空着，只有一盏灯亮着。</div>
                  ) : (
                    <div className={styles.peopleGrid}>
                      {view.people.map((p) => (
                        <article key={p.name} className={styles.person}>
                          <div className={styles.personTop}>
                            <span className={styles.avatar} aria-hidden="true">{p.name.slice(0, 1)}</span>
                            <div>
                              <h4>{p.name}</h4>
                              <p className={styles.role}>{p.role}{p.tier ? ` · ${p.tier}` : ""}</p>
                            </div>
                          </div>
                          <p className={styles.motif}>{p.motif}</p>
                          <div className={styles.policyRow}>
                            <span
                              className={
                                p.name === "柳眠" || p.name === "谢折枝"
                                  ? styles.policyPrivate
                                  : p.name === "白蘅"
                                    ? styles.policyGate
                                    : styles.policyArt
                              }
                            >
                              {p.name === "柳眠" || p.name === "谢折枝"
                                ? "可议私邀 · 含高潮/射精值"
                                : p.name === "白蘅"
                                  ? "隔帘琴席 · 达门槛可邀"
                                  : "驻场 · 仅清谈事务"}
                            </span>
                          </div>
                          <div className={styles.personBtns}>
                            <button
                              type="button"
                              className={styles.cardBtn}
                              disabled={busy || p.fromSheet === false}
                              onClick={() => requestCharacterCard(p.name)}
                            >
                              角色卡
                            </button>
                            <button
                              type="button"
                              className={styles.talkBtn}
                              onClick={() => openTalk(p)}
                              disabled={busy || p.fromSheet === false}
                              title={p.fromSheet === false ? "角色卡还没接通" : `当面问${p.name}几句`}
                              data-action="brothel-talk"
                              data-who={p.name}
                            >
                              交谈
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                  <p className={styles.hint}>
                    点人物下的「交谈」，当面问她/他——答话由真角色卡、她的记忆与耳闻现推；她未必知道，也未必说全。想谈价、立规矩、动手闹事，仍可离楼后在推演话框里写，由故事推演说了算。
                  </p>
                </section>

                <section className={styles.membersBox}>
                  <div className={styles.secHead}>
                    <h3>楼里新入名册</h3>
                    <small>{view.counts.roster} 人</small>
                  </div>
                  {view.state.members.length === 0 ? (
                    <div className={styles.noneYet}>花名册还空着。入楼的人，往后会一个个记在这里。</div>
                  ) : (
                    <ul className={styles.memberList}>
                      {view.state.members.map((m) => (
                        <li key={m.name}>
                          <b>{m.name}</b>
                          <span>{m.tier} · {ENTRY_LABEL[m.entry] || m.entry}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
          </main>

          <aside className={styles.aside} aria-label="青楼概况">
            {view && (
              <>
                <section className={styles.card}>
                  <h3>楼里的老人</h3>
                  <ul className={styles.staffList}>
                    {view.staff.map((s) => (
                      <li key={s.name}>
                        <span>{s.name}</span>
                        <small>{s.role}</small>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className={styles.card}>
                  <h3>账册一览</h3>
                  <dl className={styles.stats}>
                    <div><dt>在册</dt><dd>{view.counts.roster} 人</dd></div>
                    <div><dt>挂牌项目</dt><dd>{view.counts.activeProjects} 项</dd></div>
                    <div><dt>班表</dt><dd>{view.counts.shifts} 条</dd></div>
                    <div><dt>银钱流水</dt><dd>{view.counts.ledger} 笔</dd></div>
                  </dl>
                  <p className={styles.note}>分成旧例：楼里七成、她留三成；她那份进私账，可抵赎身。</p>
                </section>

                <section className={styles.card}>
                  <h3>楼规</h3>
                  <ul className={styles.rules}>
                    <li>自愿迎客。强人所难坏了楼里名声，九娘与护院都不会装看不见。</li>
                    <li>价、契、班表写在账房；私账与楼账分得清。</li>
                    <li>赎身有三条路：拿银子赎、替楼里办事换、或走些见不得光的门路。</li>
                  </ul>
                </section>

                <section className={styles.card}>
                  <h3>近日动静</h3>
                  {view.state.events.length === 0 ? (
                    <p className={styles.noneYet}>还没有动静。</p>
                  ) : (
                    <ul className={styles.eventList}>
                      {view.state.events.slice(-6).reverse().map((e, i) => (
                        <li key={`${e.at}-${i}`}>
                          <span>第 {e.round} 轮</span>
                          <p>{e.text}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
          </aside>
        </div>
      </div>}
      {talkWith && (
        <div className={styles.talkMask} role="dialog" aria-modal="true" aria-label={`与${talkWith}交谈`}>
          <div className={styles.talkBox}>
            <header className={styles.talkHead}>
              <div>
                <b>{talkWith}</b>
                <small>{view?.staff.find((s) => s.name === talkWith)?.role || "青楼"}</small>
              </div>
              <button type="button" className={styles.talkClose} onClick={closeTalk} disabled={talking} data-action="close-talk">
                收起 ✕
              </button>
            </header>
            <div className={styles.talkLog} ref={talkLogRef}>
              {talkLines.map((l, i) => (
                <div key={i} className={l.role === "me" ? styles.talkMe : l.role === "npc" ? styles.talkNpc : styles.talkSys}>
                  {l.text}
                  {l.pending ? " …" : ""}
                </div>
              ))}
              {talking && talkLines[talkLines.length - 1]?.role === "me" && (
                <div className={styles.talkSys}>{talkWith}正在斟酌怎么答你……</div>
              )}
            </div>
            <form
              className={styles.talkForm}
              onSubmit={(e) => {
                e.preventDefault();
                void sendTalk();
              }}
            >
              <textarea
                ref={talkInputRef}
                className={styles.talkInput}
                value={talkInput}
                onChange={(e) => setTalkInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendTalk();
                  }
                }}
                placeholder={`问${talkWith}点什么……（Enter 发送，Shift+Enter 换行）`}
                rows={2}
                disabled={talking}
                maxLength={300}
                aria-label={`对${talkWith}说的话`}
              />
              <button type="submit" className={styles.talkSend} disabled={talking || !talkInput.trim()} data-action="send-talk">
                {talking ? "听着…" : "发问"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );

  return typeof document !== "undefined" ? createPortal(node, document.body) : node;
}
