"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { formationSlots, reactions, stances, type BattleStance, type FieldView } from "@/core/game/battle-formation";
import type { BattleRecord } from "@/core/game/battle-types";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { silhouetteForCharacter } from "@/core/game/appearance-profile";
import { EncounterScenery } from "./EncounterScenery";
import { wardImage } from "./ward-art";
import { EquipmentSlots } from "./EquipmentSlots";
import { SceneCastRail } from "./SceneCastRail";
import { ArtImpact, useReleaseGrace, type Contact } from "./ArtImpact";
import { UltimateCutin } from "./UltimateCutin";
import { ULTIMATE_TIMING, planUltimate, ultimateBeatSheet } from "@/core/game/battle-ultimate";
import { comboBeats, dodgeVector, type KnockKind } from "@/core/game/battle-motion";
import { effectOf, impactOf, visualFor } from "@/core/game/study-loadout";
import "./formation.css";
import "./battle-motion.css";
import { BattleAfter } from "./BattleAfter";
import { ActionIcon, type ActionIconName } from "./ActionIcon";

const quickActions = [
  ["attack", "攻击", "attack"], ["defend", "防御", "defense"], ["run", "逃跑", "flee"],
] as const;
const reactionIcons = {
  pass: "watch", run: "flee", counter: "clash", block: "defense", protect: "protect", dodge: "flee",
} satisfies Record<keyof typeof reactions, ActionIconName>;

function scenery(f: FieldView) {
  const light = f.night ? "night" : "day";
  if (f.venue === "arena") return wardImage("arena", light);
  for (const [pattern, name] of [
    ["公堂|卫所", "justice"],
    ["客栈", "inn"],
    ["市|街", "market"],
    ["宅|府", "manor"],
    ["茶", "tea"],
  ]) {
    if (new RegExp(pattern).test(f.place)) return wardImage(name, light);
  }
  return (
    "/dungeon-scenes/" +
    (/林|山/.test(f.place)
      ? "forest"
      : /河|渡|江/.test(f.place)
        ? "river"
        : /村/.test(f.place)
          ? "village"
          : /城|镇/.test(f.place)
            ? "town"
            : "wilds") +
    ".webp"
  );
}
type Cmd = { kind: string } & Record<string, string | undefined>;
const stanceOrder: BattleStance[] = ["feint", "steady", "heavy"];
/** 阵位坐标（与 formation.css 的 .bf-piece[data-slot] 对齐），用于把台词气泡贴到说话人旁边 */
const SEAT_POS: Record<string, { x: number; y: number; below?: boolean }> = {
  n: { x: 50, y: 16, below: true },
  nw: { x: 39, y: 16, below: true },
  ne: { x: 61, y: 16, below: true },
  "n-left": { x: 39, y: 16, below: true },
  "n-right": { x: 61, y: 16, below: true },
  w1: { x: 13, y: 32 },
  w2: { x: 13, y: 68 },
  e1: { x: 87, y: 32 },
  e2: { x: 87, y: 68 },
  sw: { x: 39, y: 84 },
  s: { x: 50, y: 84 },
  se: { x: 61, y: 84 },
};
const USABLE_KIND_LABEL: Record<string, string> = {
  heal: "疗伤",
  qi: "回气",
  dispel: "宁神",
  shield: "护体",
  damage: "伤敌",
  break: "破守",
};
function isUsableItem(item?: { usable?: any }) {
  return Boolean(item?.usable && typeof item.usable === "object" && item.usable.kind !== "manual");
}
function isMedicineItem(item?: { name?: string; category?: string; craft?: any }) {
  return Boolean(
    item &&
      !item.craft &&
      /药|丹|medicine|potion/.test(`${item.name || ""} ${item.category || ""}`) &&
      !/毒|暗器/.test(item.name || ""),
  );
}
function isWeaponItem(item?: { name?: string; category?: string; rawCategory?: string; damaged?: boolean; craft?: any; locked?: boolean; cursed?: boolean }) {
  return Boolean(
    item &&
      !item.damaged &&
      !item.craft &&
      !item.locked &&
      !item.cursed &&
      /武器|兵器|weapon|剑|刀|枪|棍|暗器|匕|刃|杖/.test(`${item.rawCategory || ""} ${item.category || ""} ${item.name || ""}`),
  );
}
function contactDuration(phase?: string) {
  if (phase === "break") return 1380;
  if (phase === "counter") return 1100;
  if (phase === "combo") return 980;
  if (phase === "recoil") return 820;
  return 1280;
}
export function FormationStage({
  initial,
  sagaId,
  onClose,
  onChange,
  backdrop,
}: {
  initial: FieldView;
  sagaId: string;
  onClose: () => void;
  onChange?: (b?: BattleRecord) => void;
  backdrop?: string;
}) {
  const [f, set] = useState(initial),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [sound, mute] = useState(true),
    [fx, setFx] = useState(() => {
      try {
        return typeof window === "undefined" || localStorage.getItem("nf-battle-fx") !== "off";
      } catch {
        return true;
      }
    }),
    [stance, setStance] = useState<BattleStance>("steady");
  const [picked, pick] = useState(""),
    [tab, open] = useState(0),
    [selectedSkill, learn] = useState<string | null>(null),
    [alias, rename] = useState("");
  const skill = selectedSkill ?? "";
  const [note, write] = useState(""),
    [text, say] = useState(""),
    [item, select] = useState(""),
    [visible, show] = useState(false);
  const [seen, ack] = useState(-1);
  const [contactQueue, setContactQueue] = useState<Contact[]>([]);
  const [displayHp, setDisplayHp] = useState<Record<string, number> | null>(null);
  const [trailHp, setTrailHp] = useState<Record<string, number> | null>(null);
  const [hpHitTarget, setHpHitTarget] = useState<string>("");
  const [hitPop, setHitPop] = useState<{
    key: string;
    target: string;
    text: string;
    kind: "hit" | "break" | "counter" | "guard" | "evade";
  } | null>(null);
  const trailTimersRef = useRef<number[]>([]);
  const contact = contactQueue[0] || null;
  // 打击位移（2027-01-02）：命中/被击退/闪避 的贴身动作，纯 CSS 关键帧
  const [knock, setKnock] = useState<
    { seat: string; kind: KnockKind; key: number; dx: number; lift: number; rot: number; ms: number; bound?: boolean } | null
  >(null);
  const knockTimers = useRef<number[]>([]);
  useEffect(() => () => knockTimers.current.forEach((t) => window.clearTimeout(t)), []);
  // 大招：先停两秒出 Cut-in（喊出来），再让命中演出落下去（2027-01-02）
  const [ultArmed, setUltArmed] = useState(true);
  useEffect(() => {
    if (!contact || !contact.move.ultimate) {
      setUltArmed(true);
      return;
    }
    setUltArmed(false);
    // 命中演出排在整段 Cut-in 之后落下（否则击退/闪白/伤害都被大字压住看不见）
    const t = window.setTimeout(() => setUltArmed(true), ULTIMATE_TIMING.cutinMs);
    return () => window.clearTimeout(t);
  }, [contact?.id]);
  const clearTrailTimers = () => {
    trailTimersRef.current.forEach((id) => window.clearTimeout(id));
    trailTimersRef.current = [];
  };
  useEffect(() => () => clearTrailTimers(), []);
  const toggleFx = () => {
    setFx((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("nf-battle-fx", next ? "on" : "off");
      } catch {}
      if (!next) {
        clearTrailTimers();
        setContactQueue([]);
        setDisplayHp(null);
        setTrailHp(null);
        setHitPop(null);
        setHpHitTarget("");
      }
      return next;
    });
  };
  const grace=useReleaseGrace(f.revision);
  useEffect(()=>{
    if (!contact) return;
    const timer = window.setTimeout(() => {
      setContactQueue((prev) => {
        const rest = prev.slice(1);
        if (!rest.length) {
          setDisplayHp(null);
          setTrailHp(null);
          setHitPop(null);
          setHpHitTarget("");
        }
        return rest;
      });
    }, contact.duration + 50 + (contact.move.ultimate ? ULTIMATE_TIMING.cutinMs : 0));
    return () => window.clearTimeout(timer);
  },[contact]);
  const handleHit = () => {
    if (!contact?.move.target) return;
    const targetName = contact.move.target;
    const dmg = contact.move.damage || 0;
    const phase = contact.move.phase;
    const effect = contact.move.effect || "";
    const kind =
      phase === "break" || /破防/.test(effect)
        ? "break"
        : phase === "counter"
          ? "counter"
          : /闪避|落空/.test(effect)
            ? "evade"
            : /招架|格挡|护住/.test(effect)
              ? "guard"
              : "hit";
    const text =
      kind === "evade"
        ? "闪身"
        : kind === "break"
          ? `破防 −${dmg}`
          : kind === "counter"
            ? `反击 −${dmg}`
            : kind === "guard"
              ? dmg > 0 ? `招架 −${dmg}` : "招架"
              : dmg > 0 ? `−${dmg}` : "";
    if (text) {
      setHitPop({ key: `${contact.revision}-${contact.stepIndex}`, target: targetName, text, kind });
    }
    {
      // 打击位移（2027-01-02 · 物理层）：按伤害与站位算抛物线推距，推到舞台边夹住。
      // 第三轮：① 大招 / 破防 / 重击 按拍连击（comboBeats：大招 3 拍、破防 2 拍、普通 1 拍）
      //         ② 闪身方向解算（dodgeVector：外侧贴边就翻往里闪）
      const seatIdx = f.fighters.findIndex((p) => p.name === targetName);
      const seat = f.fighters[seatIdx]?.id;
      if (seat && kind !== "guard") {
        const k: KnockKind = kind === "evade" ? "dodge" : kind === "break" ? "break" : dmg >= 24 || kind === "counter" ? "heavy" : "hit";
        const posX = SEAT_POS[slots[seatIdx]]?.x ?? 50;
        const base = { damage: dmg, dir: (posX >= 50 ? 1 : -1) as 1 | -1, posPct: posX, stageWidth: 960 };
        const beats =
          k === "dodge"
            ? [dodgeVector(base)]
            : comboBeats({ ...base, kind: k, ...(contact.move.ultimate ? { beats: ULTIMATE_TIMING.comboBeats } : {}) });
        // 拍点表（四轮）：三拍连击与 Cut-in 五拍共读同一张表（battle-ultimate.ultimateBeatSheet），
        // 不再在这里写死 220ms——改拍速只改 ULTIMATE_TIMING.stepMs。
        const bar = ultimateBeatSheet(ULTIMATE_TIMING);
        const beatAt = (i: number) => bar.comboAt[i] ?? i * ULTIMATE_TIMING.stepMs;
        const token = Date.now();
        knockTimers.current.forEach((t) => window.clearTimeout(t));
        knockTimers.current = [];
        beats.forEach((v, i) => {
          const key = token + i;
          const fire = () =>
            setKnock({ seat, kind: k, key, dx: v.dx, lift: v.lift, rot: v.rot, ms: v.ms, bound: v.clamped });
          if (i === 0) fire();
          else knockTimers.current.push(window.setTimeout(fire, beatAt(i)));
        });
        const last = beats[beats.length - 1];
        const done = beatAt(beats.length - 1) + last.ms + 80;
        knockTimers.current.push(
          window.setTimeout(
            () => setKnock((cur) => (cur && cur.key >= token && cur.key <= token + beats.length ? null : cur)),
            done,
          ),
        );
      }
    }
    if (dmg > 0 && !contact.replay) {
      setHpHitTarget(targetName);
      const finalHp = f.fighters.find((p) => p.name === targetName)?.hp ?? 0;
      let nextVal = finalHp;
      setDisplayHp((prev) => {
        if (!prev) return prev;
        const cur = prev[targetName];
        if (cur === undefined) return prev;
        nextVal = Math.max(finalHp, cur - dmg);
        return { ...prev, [targetName]: nextVal };
      });
      const tId = window.setTimeout(() => {
        setTrailHp((prev) => {
          if (!prev) return prev;
          return { ...prev, [targetName]: nextVal };
        });
      }, 260);
      const clearHitId = window.setTimeout(() => {
        setHpHitTarget((cur) => (cur === targetName ? "" : cur));
      }, 480);
      trailTimersRef.current.push(tId, clearHitId);
    }
  };
  // 战录重演（2027-01-02 三轮）：把某一回合的招式按原样再演一遍——只放演出，不改血量、不结算
  // 第四轮：同一套构造复用于「整场连播」——从第一回合一路演到最后一回合
  const buildReplay = (rounds: FieldView["rounds"]): Contact[] => {
    const queue: Contact[] = [];
    for (const r of rounds) {
      const moves = (r.moves || []).filter((m) => m.target && impactOf(m) !== "quiet");
      moves.forEach((m, idx) => {
        queue.push({
          id: `replay-${r.index}-${idx}-${queue.length}`,
          move: m,
          art: m.move,
          visual: visualFor(m.move, impactOf(m), m.effects?.fx),
          revision: f.revision,
          stepIndex: queue.length,
          totalSteps: 0,
          sound,
          fx: true,
          duration: contactDuration(m.phase),
          replay: true,
        });
      });
    }
    return queue.map((c) => ({ ...c, totalSteps: queue.length }));
  };
  const playReplay = (rounds: FieldView["rounds"]) => {
    if (!fx || busy || contactQueue.length > 0) return;
    const queue = buildReplay(rounds);
    if (!queue.length) return;
    clearTrailTimers();
    setContactQueue(queue);
  };
  const replayRound = (r: FieldView["rounds"][number]) => playReplay([r]);
  const replayAll = () => playReplay(f.rounds || []);
  const canReplay = (r: FieldView["rounds"][number]) =>
    fx && !busy && contactQueue.length === 0 && (r.moves || []).some((m) => m.target && impactOf(m) !== "quiet");
  const replayableCount = (rounds: FieldView["rounds"]) =>
    rounds.reduce((n, r) => n + (r.moves || []).filter((m) => m.target && impactOf(m) !== "quiet").length, 0);
  const canReplayAll = () => fx && !busy && contactQueue.length === 0 && replayableCount(f.rounds || []) > 0;
  const retry=useRef<Cmd|null>(null);
  const flight = useRef(false);
  const arena = f.venue === "arena",
    active = !f.result;
  const get = (id?: string) => f.fighters.find((p) => p.id === id);
  const actor = get(f.queue[0]),
    me = get(f.me),
    reply = f.pending,
    dest = get(reply?.target);
  const foes = f.fighters.filter((p) => p.side !== me?.side && !p.out && p.hp > 0);
  const target = foes.find((p) => p.id === picked) || foes[0],
    turn = !!me && active && !!me.hp && !me.out && (actor === me || !!reply);
  const disabled = !turn || busy,
    slots = formationSlots(f.fighters.length, f.fighters);
  // 必杀宣言（2027-01-02）：角色自己写的那一句；够格的玩家与对手，开局就由本人落笔
  // 二轮：不再只替玩家写；学成更好的必杀（swapTo）→ 自动换招重拟
  type UltLine = { line: string; art?: string; drafted?: boolean; swapTo?: string };
  const [ultLines, setUltLines] = useState<Record<string, UltLine>>(() => ({ ...(f.ultimates || {}) }));
  const [ultBusyName, setUltBusyName] = useState<string | null>(null);
  const ultTried = useRef<Set<string>>(new Set());
  useEffect(() => {
    setUltLines({ ...(f.ultimates || {}) });
  }, [f.revision]);
  const askUltimate = async (name: string, opts: { regen?: boolean; newArt?: string; occasion?: string } = {}) => {
    if (!name || ultBusyName) return;
    setUltBusyName(name);
    try {
      const r = await fetch("/api/game/ultimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sagaId,
          name,
          regenerate: !!opts.regen,
          occasion: opts.occasion || (opts.regen ? "重写" : opts.newArt ? "换招" : "初始"),
          ...(opts.newArt ? { newArt: opts.newArt } : {}),
        }),
      });
      const j = await r.json().catch(() => null);
      if (j?.ok && j.line) {
        setUltLines((prev) => ({
          ...prev,
          [name]: {
            line: j.line,
            ...(j.art ? { art: j.art } : prev[name]?.art ? { art: prev[name].art } : {}),
            drafted: true,
          },
        }));
      }
    } catch {
      /* 没配模型就不写，兜底句照用 */
    } finally {
      setUltBusyName(null);
    }
  };
  useEffect(() => {
    // 开局就定好：玩家 + 够格对手，凡是还没由本人写过、或该换招的，逐个落笔（一次一人）
    if (ultBusyName) return;
    const map = f.ultimates || {};
    for (const [name, u] of Object.entries(map)) {
      const cur = ultLines[name];
      if (cur?.drafted && !u.swapTo) continue;
      const key = `${name}:${u.swapTo || "init"}`;
      if (ultTried.current.has(key)) continue;
      ultTried.current.add(key);
      void askUltimate(name, u.swapTo ? { newArt: u.swapTo, occasion: u.drafted ? "换招" : "初始" } : {});
      return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.name, f.revision, f.ultimates, ultBusyName, ultLines]);
  // 空串是明确选择的徒手。刚进场和只看目标时都不出招。
  const aiming = selectedSkill !== null && !disabled && !f.footwork?.includes(skill);
  const canHit = (id: string) => aiming && (!reply || reply.actor === id) && foes.some(p => p.id === id);
  const last = f.rounds.at(-1),
    hit = contact?.move,
    chosen = f.bag.find((i) => i.name === item) || f.bag[0];
  const lines=(f.dialogue||[]).filter((line,i,all)=>!all.slice(i+1).some(x=>x.id===line.id)).slice(-3);
  const send = async (cmd: Cmd) => {
    if (flight.current) return;
    flight.current = true;
    retry.current=cmd;
    lock(true);
    fail("");
    try {
      const res = await fetch(arena ? "/api/game/world/arena" : "/api/game/battle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(arena ? { op: "exchange" } : { action: "exchange", sagaId }),
          sessionId: f.sessionId,
          battleId: f.id,
          revision: f.revision,
          ...cmd,
          ...(!f.spent.say && text.trim() && ["attack","respond","defend","run"].includes(cmd.kind) ? {speech:text.trim()} : {}),
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.field) throw Error(j.error || "未能出手");
      const prevHp = Object.fromEntries(f.fighters.map((p) => [p.name, p.hp]));
      const lastRoundIdx = last?.index ?? 0;
      retry.current=null;
      set(j.field);
      if (cmd.kind === "rename") rename("");
      if (cmd.kind === "say" || cmd.kind === "unmask") say("");
      if (!["read", "rename", "say", "bag"].includes(cmd.kind)) {
        write("");
        learn(null);
        rename("");
        say("");
        const next:FieldView=j.field;
        const moves = next.rounds
          .filter((r) => r.index > lastRoundIdx)
          .flatMap((r) => r.moves)
          .filter((m) => m.target && impactOf(m) !== "quiet");
        if (fx && moves.length) {
          clearTrailTimers();
          const queue: Contact[] = moves.map((m, idx) => {
            const art = m.actor === me?.name && cmd.skill ? cmd.skill : m.move;
            const visual = visualFor(art, impactOf(m), m.effects?.fx);
            return {
              id: `${next.revision}-${idx}`,
              move: m,
              art,
              visual,
              revision: next.revision,
              stepIndex: idx,
              totalSteps: moves.length,
              sound,
              fx: true,
              duration: contactDuration(m.phase),
            };
          });
          // 单段与多段统一先锁住旧血量，待飞行到位命中顿挫瞬间再狠砍血条！
          setDisplayHp(prevHp);
          setTrailHp(prevHp);
          setHitPop(null);
          setHpHitTarget("");
          setContactQueue(queue);
        } else {
          clearTrailTimers();
          setContactQueue([]);
          setDisplayHp(null);
          setTrailHp(null);
          setHitPop(null);
          setHpHitTarget("");
        }
      }
      if (j.field.result) onChange?.(j.battle);
    } catch (e) {
      fail(e instanceof Error ? e.message : "未能出手");
    } finally {
      flight.current = false;
      lock(false);
    }
  };
  const forceStop = async () => {
    if (flight.current) return;
    flight.current = true;
    lock(true);
    fail("");
    try {
      const res = await fetch("/api/game/battle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop", sagaId, battleId: f.id }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw Error(j.error || "未能罢手");
      if (j.battle?.formation) set(j.battle.formation);
      else set((prev) => ({ ...prev, result: j.battle?.result || "双方罢手，未分胜负" }));
      onChange?.(j.battle);
    } catch (e) {
      fail(e instanceof Error ? e.message : "未能罢手");
    } finally {
      flight.current = false;
      lock(false);
    }
  };
  useEffect(() => {
    show(true);
    if (!initial.result && (!arena || !initial.bag.length)) void send({ kind: "read" });
  }, []);
  useEffect(() => {
    if (!visible || !active || busy || turn || error || reply || contactQueue.length > 0) return;
    const t = setTimeout(() => void send({ kind: "advance" }), f.notice?.length ? 1600 : 520);
    return () => clearTimeout(t);
  }, [visible, active, busy, turn, error, reply, f.revision, contactQueue.length]);
  useEffect(() => {
    if (!f.notice?.length) return;
    const id = setTimeout(() => ack(f.revision), 2300);
    return () => clearTimeout(id);
  }, [f.revision]);
  const chooseTarget = (id: string) => {
    if (!foes.some(p => p.id === id)) return;
    pick(id);
    if (!canHit(id)) return;
    const move = { skill, stance, note: note.trim() || undefined };
    if (reply) void send({ kind: "respond", choice: "counter", ...move });
    else void send({ kind: "attack", target:id, ...move });
  };
  const quick = (kind: string) =>
    void send({ kind, target: target?.id, stance: kind === "attack" ? stance : undefined, note:note.trim() || undefined,
      skill:kind === "attack" || (kind === "run" && f.footwork?.includes(skill)) ? skill : "" });
  const bag = (op: string, name = chosen?.name) =>
    void send({
      kind: "bag",
      ...(arena ? { bagOp: op } : { op }),
      item: name,
      ...(op === "use" && target ? { target: target.id } : {}),
    });
  const background = backdrop || f.backdrop || scenery(f);
  const landscape =
    f.backdrop === "/dungeon-scenes/river.webp"
      ? "shore"
      : f.backdrop === "/dungeon-scenes/house.webp"
        ? "forge"
        : f.backdrop === "/dungeon-scenes/sky-isle.webp"
          ? "shrine"
          : null;
  const pane = f.notice?.length && seen !== f.revision;
  if (!visible) return null;
  return createPortal(
    <section
      className="bf-stage"
      role="dialog"
      aria-modal="true"
      aria-label={f.gate || f.fighters.length === 9 ? "山门战阵" : "八方战阵"}
      data-seats={f.fighters.length}
      data-revision={f.revision}
      data-fx={fx ? "on" : "off"}
    >
      {landscape ? (
        <div className="bf-scene" data-image={background}>
          <EncounterScenery kind={landscape} />
        </div>
      ) : (
        <img className="bf-scene" src={background} alt="" />
      )}
      <header>
        <strong>{f.place || (arena ? "地下擂台" : "野外")}</strong>
        <span>{f.clock}</span>
        {f.stock && <span role="status">保底演出中</span>}
        <nav>
          {f.queue.map((id) => (
            <span key={id}>{get(id)?.name}</span>
          ))}
        </nav>
        {error && retry.current && <button disabled={busy} onClick={()=>retry.current&&void send(retry.current)}>重试</button>}
        <button className="bf-fx-btn" aria-pressed={fx} onClick={toggleFx}>{fx ? "特效开" : "特效关"}</button>
        <button onClick={() => mute(!sound)}>{sound ? "静音" : "开声"}</button>
        {active && !f.revision && (
          turn && f.venue === "spar" && f.fighters.length === 2 ? (
            <button disabled={busy} onClick={() => void send({ kind: "stop" })}>停手</button>
          ) : (
            <button
              disabled={busy}
              data-testid="formation-force-stop"
              onClick={() => void forceStop()}
            >
              罢手
            </button>
          )
        )}
        {active && !arena && (
          <button disabled={disabled||(!f.offer&&f.spent.say)} onClick={() => void send(f.offer?{kind:"agree"}:{ kind: "say",text:"且慢，咱们罢手谈谈。",target:target?.id })}>
            {f.offer?"同意罢手":"求和"}
          </button>
        )}
        <button disabled={busy} onClick={onClose}>
          收起
        </button>
      </header>
      <div className="bf-body">
        <aside className="bf-quick">
          {quickActions.map(([kind, label, icon]) => (
            <button
              key={kind}
              disabled={disabled || !!reply || (kind === "attack" && !!f.footwork?.includes(skill))}
              onClick={() => quick(kind)}
            >
              <ActionIcon name={icon} />
              {label}
            </button>
          ))}
          <div className="bf-stance-bar" role="group" aria-label="架势">
            {stanceOrder.map((s) => (
              <button
                key={s}
                data-stance={s}
                aria-pressed={stance === s}
                disabled={busy || !turn}
                onClick={() => setStance(s)}
              >
                {stances[s].label}
                {s === "heavy" && (me?.momentum || 0) >= 3 ? " · 大招" : ""}
              </button>
            ))}
          </div>
        </aside>
        <main>
          {f.fighters.map((p, i) => {
            const impact = hit?.target === p.name;
            const shownHp = displayHp && displayHp[p.name] !== undefined ? displayHp[p.name] : p.hp;
            const shownTrail = trailHp && trailHp[p.name] !== undefined ? trailHp[p.name] : shownHp;
            const hpPct = p.max > 0 ? Math.max(0, Math.min(100, (100 * shownHp) / p.max)) : 0;
            const trailPct = p.max > 0 ? Math.max(hpPct, Math.min(100, (100 * shownTrail) / p.max)) : 0;
            const mom = p.momentum || 0;
            const stateTag = p.exposed
              ? { kind: "exposed", text: "破绽" }
              : mom >= 2
                ? { kind: "momentum", text: mom >= 3 ? "势·满" : "势·二" }
                : null;
            const popForMe = hitPop && hitPop.target === p.name ? hitPop : null;
            return (
              <button
                className="bf-piece"
                data-slot={slots[i]}
                data-seat={p.id}
                data-aura={p===me && (p.maxQi||0)>40}
                data-acting={p === actor}
                data-focus={p === target}
                data-aim={canHit(p.id)}
                data-momentum={mom}
                data-exposed={!!p.exposed}
                data-hp-hit={hpHitTarget === p.name ? "true" : undefined}
                title={canHit(p.id) ? (f.aliases[skill] || skill || "徒手") + " · " + p.name : undefined}
                data-out={p.out || !p.hp}
                data-motion={knock && knock.seat === p.id ? knock.kind : undefined}
                data-bound={knock && knock.seat === p.id && knock.bound ? "true" : undefined}
                key={knock && knock.seat === p.id ? `${p.id}-${knock.key}` : p.id}
                style={
                  knock && knock.seat === p.id
                    ? ({
                        ["--knock-x" as string]: `${knock.dx}px`,
                        ["--knock-lift" as string]: `${knock.lift}px`,
                        ["--knock-rot" as string]: `${knock.rot}deg`,
                        ["--knock-ms" as string]: `${knock.ms}ms`,
                      } as CSSProperties)
                    : undefined
                }
                onClick={() => {
                  if (foes.includes(p)) chooseTarget(p.id);
                  else if (!p.masked) requestCharacterCard(p.name);
                }}
              >
                {popForMe && (
                  <span key={`pop-${popForMe.key}`} className="bf-hit-pop" data-kind={popForMe.kind}>
                    {popForMe.text}
                  </span>
                )}
                <span
                  key={impact ? `${contact?.revision}-${contact?.stepIndex}` : 0}
                  className="bf-face"
                  data-impact={impact ? hit.effect : ""}
                >
                  <img
                    src={p.portrait}
                    alt={p.name}
                    onError={(e) => {
                      e.currentTarget.src = silhouetteForCharacter();
                    }}
                  />
                  {stateTag && !p.out && p.hp > 0 && (
                    <span className="bf-state-tag" data-kind={stateTag.kind}>
                      {stateTag.text}
                    </span>
                  )}
                  <small>
                    {p.out
                      ? "已退"
                      : !p.hp
                        ? "倒地"
                        : p.guard
                          ? "守"
                          : p === actor
                            ? "先手"
                            : p.masked
                              ? "蒙面"
                              : p === me
                                ? "我"
                                : p.side === me?.side
                                  ? "友"
                                  : "敌"}
                  </small>
                </span>
                <b>{p.name}</b>
                {!!p.conditions?.length&&p.hp>0&&!p.out&&<span className="bf-conditions"
                  aria-label={p.name+"的状态"} title={p.conditions.map(t=>t.kind+" · 余"+t.remaining+"次行动").join("，")}>
                  {p.conditions.map(t=><span key={t.kind}>{t.kind}{t.remaining}</span>)}
                </span>}
                <i>
                  <span className="bf-hp-trail" style={{ width: trailPct + "%" }} />
                  <u style={{ width: hpPct + "%" }} />
                  <span className="bf-hp-num">{shownHp}/{p.max}</span>
                </i>
                {p===me && <span className="bf-vitals" aria-label="战中气血与内功">
                  气 {p.qi??40}/{p.maxQi??40}
                </span>}
              </button>
            );
          })}
          {contact?.move.ultimate && (
            <div className="bf-ult-stage" data-armed={ultArmed ? "true" : undefined}>
              <UltimateCutin
                key={`ult-${contact.revision}-${contact.stepIndex}`}
                plan={planUltimate({ move: contact.move, tone: effectOf(contact.art).tone })!}
                portrait={f.fighters.find((p) => p.name === contact.move.actor)?.portrait}
              />
            </div>
          )}
          {contact && fx && ultArmed && (
            <ArtImpact
              key={`${contact.revision}-${contact.stepIndex}`}
              contact={contact}
              field={f}
              onHit={handleHit}
            />
          )}
          {/* 阵前对话贴到说话人旁边，中间那块只留推演正文（2027-01-02） */}
          {lines.length > 0 && (
            <div className="bf-bubbles" aria-label="阵前对话" aria-live="polite">
              {lines.map((line) => {
                const seat = f.fighters.find((p) => p.id === line.id);
                const slot = seat ? slots[f.fighters.indexOf(seat)] : undefined;
                const pos = slot ? SEAT_POS[slot] : undefined;
                return (
                  <p
                    key={line.id}
                    className="bf-bubble"
                    data-self={line.id === me?.id}
                    data-side={seat?.side}
                    data-seat={slot}
                    data-pos={pos?.below ? "below" : "above"}
                    style={pos ? { left: `${pos.x}%`, top: `${pos.y}%` } : undefined}
                  >
                    <b>{line.name}</b>
                    <span>「{line.words}」</span>
                  </p>
                );
              })}
            </div>
          )}
          <article className="bf-center">
            {pane ? (
              f.notice?.map((n) => (
                <div className="bf-news" key={n.id} role="status">
                  <img src={get(n.id)?.portrait} alt="" />
                  {n.text}
                </div>
              ))
            ) : (
              <>
                <h2>{aiming ? (f.aliases[skill] || skill || "徒手") + (reply ? " · 点来敌对轰" : " · 选对手")
                  : f.result || (reply ? "应对拍" : actor?.name + " · 出招")}</h2>
                {!last?.narration.includes("道：「")&&<p aria-live="polite">{last?.narration || "风过衣袂，四下无声。"}</p>}
                {last?.events?.map((e) => (
                  <p key={e}>{e}</p>
                ))}
              </>
            )}
          </article>
        </main>
        <aside className="bf-hand">
          <div className="bf-mark">
            <b>{target?.name || "战录"}</b>
            {target && !target.masked && (
              <button onClick={() => requestCharacterCard(target.name)}>看卡</button>
            )}
            {target?.masked && (
              <>
                <button
                  disabled={disabled || !!reply}
                  onClick={() => void send({ kind: "unmask", target: target.id, method: "pull" })}
                >
                  扯面
                </button>
                <button
                  disabled={disabled || !!reply}
                  onClick={() => void send({ kind: "unmask", target: target.id, method: "signature" })}
                >
                  逼招
                </button>
                <button
                  disabled={disabled || !!reply || !text || f.spent.say}
                  onClick={() => void send({ kind: "unmask", target: target.id, method: "code", code: text })}
                >
                  暗号
                </button>
              </>
            )}
          </div>
          <div className="bf-tabs">
            {["本事", "行囊", "战录"].map((t, i) => (
              <button aria-pressed={tab === i} key={t} onClick={() => { learn(null); open(i); }}>
                {t}
              </button>
            ))}
          </div>
          <div className="bf-scroll">
            {tab === 0 ? (
              <>
                {me && ultLines[me.name] && (
                  <div className="bf-ultimate" aria-label="我的必杀技">
                    <div className="bf-ultimate-h">
                      <span>必杀 · 由你亲口喊出{ultLines[me.name].art ? ` · ${ultLines[me.name].art}` : ""}</span>
                      <button
                        type="button"
                        disabled={!!ultBusyName}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          void askUltimate(me.name, { regen: true, occasion: "重写" });
                        }}
                        title="让角色自己重写一句（大模型以本人身份落笔）"
                      >
                        {ultBusyName === me.name ? "落笔…" : "换一句"}
                      </button>
                    </div>
                    <em>{ultLines[me.name].line}</em>
                  </div>
                )}
                {target && target.name !== me?.name && ultLines[target.name] && (
                  <div className="bf-ultimate bf-ultimate-foe" aria-label={`${target.name}的必杀技`}>
                    <div className="bf-ultimate-h">
                      <span>
                        {target.name}的必杀 · 由TA亲口喊出{ultLines[target.name].art ? ` · ${ultLines[target.name].art}` : ""}
                      </span>
                      <button
                        type="button"
                        disabled={!!ultBusyName}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          void askUltimate(target.name, { regen: true, occasion: "重写" });
                        }}
                        title="让对方自己重写一句（大模型以他本人身份落笔）"
                      >
                        {ultBusyName === target.name ? "落笔…" : "让TA重说一句"}
                      </button>
                    </div>
                    <em>{ultLines[target.name].line}</em>
                  </div>
                )}
                <div className="bf-arts">
                  {["", ...f.skills].map((s) => (
                    <button
                      key={s}
                      aria-pressed={selectedSkill === s}
                      disabled={disabled || !!f.blockedSkills?.[s]}
                      onClick={() => {
                        learn(selectedSkill === s ? null : s);
                        fail("");
                        rename("");
                      }}
                    >
                      {f.aliases[s] || s || "徒手"}{f.blockedSkills?.[s] && " · " + f.blockedSkills[s]}
                    </button>
                  ))}
                </div>
                {skill && <p className="bf-move-hint">
                  {effectOf(skill).description} · {effectOf(skill).force ? (me?.qi??40)>=8 ? "耗气 8" : "气力不足 · 平击" : "身法"}
                </p>}
                {skill && (
                  <div className="bf-input bf-rename">
                    <input
                      placeholder="招式新名"
                      maxLength={12}
                      value={alias}
                      onChange={(e) => rename(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.nativeEvent.isComposing && alias.trim() && !disabled) {
                          void send({ kind: "rename", skill, alias: alias.trim() });
                        }
                      }}
                    />
                    <button
                      disabled={disabled || !alias.trim()}
                      onClick={() => void send({ kind: "rename", skill, alias: alias.trim() })}
                    >
                      改名
                    </button>
                  </div>
                )}
              </>
            ) : tab === 1 ? (
              <>
                <div className="bf-input">
                  <select
                    aria-label="随身物件"
                    value={chosen?.name || ""}
                    onChange={(e) => select(e.target.value)}
                  >
                    {f.bag.map((i) => (
                      <option key={i.id} value={i.name}>
                        {i.name} ×{i.quantity}
                      </option>
                    ))}
                  </select>
                </div>
                {chosen && (
                  <div className="bf-bag-meta">
                    <b>{chosen.name}</b>
                    <span>×{chosen.quantity}</span>
                    {chosen.equipped && <span>已装备</span>}
                    {isUsableItem(chosen) && (
                      <span>{USABLE_KIND_LABEL[(chosen as any).usable?.kind] || "可用"}</span>
                    )}
                    {isMedicineItem(chosen) && <span>药</span>}
                    {isWeaponItem(chosen) && <span>兵</span>}
                  </div>
                )}
                <fieldset disabled={disabled || f.spent.bag}>
                  <button disabled={!chosen} onClick={() => bag("show")}>
                    展示
                  </button>
                  <button disabled={!chosen || !isUsableItem(chosen)} onClick={() => bag("use")}>
                    使用
                  </button>
                  <button disabled={!chosen || !isMedicineItem(chosen)} onClick={() => bag("eat")}>
                    服用
                  </button>
                  <button disabled={!chosen || !isMedicineItem(chosen)} onClick={() => bag("eatAll")}>
                    全服
                  </button>
                  <button disabled={!chosen || !isWeaponItem(chosen) || !!chosen.equipped} onClick={() => bag("equip")}>
                    换兵
                  </button>
                  <button onClick={() => bag("strip")}>全卸</button>
                  {f.ground.map((s) => (
                    <button key={s} onClick={() => bag("pick", s)}>
                      拾{s}
                    </button>
                  ))}
                </fieldset>
              </>
            ) : (
              <div className="bf-history">
                {(f.rounds?.length || 0) > 0 && (
                  <div className="bf-history-head">
                    <button
                      type="button"
                      className="bf-replay bf-replay-all"
                      disabled={!canReplayAll()}
                      onClick={replayAll}
                      title="从第一回合一路连演到最后一回合（只放演出，不改血量、不结算）"
                    >
                      整场连播
                    </button>
                  </div>
                )}
                {[...f.rounds].reverse().map((r) => (
                  <div key={r.index} className="bf-history-row">
                    <button
                      type="button"
                      className="bf-replay"
                      disabled={!canReplay(r)}
                      onClick={() => replayRound(r)}
                      title="把这一回合的演出重放一遍（只放演出，不改血量、不结算）"
                    >
                      重演
                    </button>
                    <p>
                      {r.narration} {r.events?.join(" ")}
                    </p>
                  </div>
                ))}
              </div>
            )}
            {tab !== 2 && (
              <EquipmentSlots
                compact
                theme="dark"
                inventory={f.bag}
                ownerName={me?.name}
                readonly
                onPickItem={(id) => {
                  learn(null);
                  select(f.bag.find((i) => i.id === id)?.name || "");
                  open(1);
                }}
              />
            )}
          </div>
          <div className="bf-notes">
            <input
              aria-label="本事附言"
              placeholder="附言（可选）"
              disabled={disabled}
              maxLength={100}
              value={note}
              onChange={(e) => write(e.target.value)}
            />
            <div className="bf-input">
              <input
                aria-label="自由意图"
                placeholder="喊话、试探、求和…"
                disabled={disabled || f.spent.say}
                value={text}
                maxLength={140}
                onChange={(e) => say(e.target.value)}
                onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing&&text.trim())void send({kind:"say",text,target:target?.id})}}
              />
              <button
                disabled={disabled || f.spent.say || !text.trim()}
                onClick={() => void send({ kind: "say", text, target: target?.id })}
              >
                {f.spent.say ? "已言" : "开口"}
              </button>
            </div>
          </div>
        </aside>
        <SceneCastRail
          cast={f.fighters
            .filter((p) => !p.out && p.id !== f.me)
            .map((p) => ({ name: p.name, src: p.portrait, locked: p.masked }))}
          key={picked}
          onTalk={(name) => {
            pick(f.fighters.find((p) => p.name === name)?.id || "");
            document.querySelector<HTMLInputElement>(".bf-notes [aria-label=自由意图]")?.focus();
          }}
          onInteract={(name) => {
            const p = f.fighters.find((f) => f.name === name);
            if (p?.masked) pick(p.id);
            else if (p) requestCharacterCard(p.name);
          }}
          label="在场"
          onSelect={(name) => chooseTarget(f.fighters.find(p => p.name === name)?.id || "")}
        />
      </div>
      <footer>
        {error && <strong role="alert">{error}</strong>}
        {reply && turn ? (
          <>
            <b>
              {get(reply.actor)?.name}　「{reply.move}」袭向{dest?.name}
              {reply.stance && (
                <em className="bf-cue" data-stance={reply.stance}>
                  {stances[reply.stance].cue}
                </em>
              )}
            </b>
            {(Object.keys(reactions) as (keyof typeof reactions)[]).map((choice) => (
              <button
                key={choice}
                disabled={busy || (dest === me && choice === "protect") || (choice === "counter" && !!f.footwork?.includes(skill))}
                {...grace(() =>
                  void send({
                    kind: "respond",
                    choice,
                    stance: choice === "counter" ? stance : undefined,
                    skill: choice === "counter" || ((choice === "run" || choice === "dodge") && f.footwork?.includes(skill)) ? skill : "",
                    note,
                  })
                )}
              >
                <ActionIcon name={reactionIcons[choice]} />
                {dest!==me&&choice==="block"?"防御自身":dest!==me&&choice==="run"?"独自逃跑":reactions[choice]}
              </button>
            ))}
          </>
        ) : (
          <span>
            {f.result || last?.narration || [me?.name, target?.name].filter(Boolean).join("　对　")}
          </span>
        )}
        {!active && !arena && (!!f.aftermath?.length || f.hasSettlement) && <BattleAfter key={f.id} sessionId={f.sessionId} battleId={f.id}/>}
      </footer>
    </section>,
    document.body,
  );
}
