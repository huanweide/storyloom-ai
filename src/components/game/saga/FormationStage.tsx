"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { ArtPlate } from "./ArtPlate";
import { artIdentity } from "@/core/game/art-identity";
import { signatureForms, readSignature } from "@/core/game/battle-signature";
import { plainConsumable, ownUltimate, formationSlots, reactions, stances, type BattleStance, type FieldView } from "@/core/game/battle-formation";
import type { BattleRecord } from "@/core/game/battle-types";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { silhouetteForCharacter } from "@/core/game/appearance-profile";
import { EncounterScenery } from "./EncounterScenery";
import { wardImage } from "./ward-art";
import { EquipmentSlots } from "./EquipmentSlots";
import { SceneCastRail } from "./SceneCastRail";
import { BattleCouncil } from "./BattleCouncil";
import { ArtImpact, useReleaseGrace, type Contact } from "./ArtImpact";
import { UltimateCutin } from "./UltimateCutin";
import { chargeFull, maskDamageText, quietBeat } from "@/core/game/battle-fx";
import { ULTIMATE_CHARGE_FULL, ultimateReady, ULTIMATE_TIMING, planUltimate } from "@/core/game/battle-ultimate";
import { contactDuration, responseOf, ROUND_GAP_MS } from "@/core/game/battle-choreography";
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
const hints = {
  attack:"按所选招式和架势攻击当前目标。未选招时用直拳。",
  defend:"用这一拍稳住守势，消除破绽并回气。下一次格挡更稳。",
  run:"尝试离开战斗。对手速度占优可能拦住去路。",
  feint:"虚招 · 骗开格挡。遇到对轰，自己容易露出破绽。只选架势，不会立即出手。",
  steady:"稳打 · 正面推进，命中可积战势。选择后点招式和对手。",
  heavy:"重击 · 压制对轰，若被格挡可能遭到反击。战势满两点时可出大招。",
  ultimate:"大招 · 满势重击。对手格挡或代挡可拦住，打空也会耗掉战势。",
  dodge:"闪身 · 侧让来招，留在战场。身法能补速度差，也可能只避开一部分。",
  block:"格挡 · 降低来招伤害。挡下重击可以反打，小心对手虚晃。",
  counter:"对轰 · 迎着来招反击，双方都可能受伤。适合截住虚招。",
  protect:"保护 · 替同伴接下这一招。",
  pass:"放弃主动接招。若已移步，则顺势闪避。",
  show:"展示物件，不消耗。对手可以接话、迟疑、转守或提议罢手。",
  use:"按物件功效结算，消耗数量或使用次数。对手会看到现场变化。",
  step:"移步 · 用这一拍侧移，消除破绽，下一次接招可顺势闪身。不会离场。",
  escape:"脱身 · 使用这门身法尝试离场，成功就退出战斗。",
};
function Sighting({ round }: { round: FieldView["rounds"][number] }) {
  const o = round.observation;
  const m=round.moves.find(x=>x.signature);
  const technique=m?.effects?.technique;
  if (!o) return null;
  return (
    <details className="bf-sighting">
      <summary>现场见闻{m?.signature?" · "+m.signature.title:""}</summary>
      {m?.signature&&<div className="bf-technique" data-triggered={technique?.triggered}>
        <ArtPlate name={m.signature.art} signature={m.signature} small className="bf-glyph"/>
        <span>{m.actor} · {m.signature.art} → {m.signature.title}
        <small>{m.signature.form} · {technique ? technique.triggered?"已触发":"未触发" : signatureForms[m.signature.form]}</small></span>
      </div>}
      <dl>
        {o.context && <><dt>背景</dt><dd>{o.context}</dd></>}
        {o.prior && <><dt>先前</dt><dd>{o.prior}</dd></>}
        <dt>眼前</dt><dd>{o.seen}</dd>
        <dt>应对</dt><dd>{o.response}</dd>
        <dt>后果</dt><dd>{o.effect}</dd>
      </dl>
    </details>
  );
}

const stanceOrder: BattleStance[] = ["feint", "steady", "heavy"];
// 单挑的台词靠在本人右侧。多人场面按实际卡片和中间字幕的边界寻找留白。
function arrangeSpeech(root:HTMLElement){
  const width=root.clientWidth,height=root.clientHeight;
  if(!width||!height)return;
  const cards=Array.from(root.querySelectorAll<HTMLElement>(".bf-piece"));
  type Area={x:number;y:number;w:number;h:number};
  const boxes:Area[]=cards.map(el=>({x:el.offsetLeft-el.offsetWidth/2,y:el.offsetTop-el.offsetHeight/2,w:el.offsetWidth,h:el.offsetHeight}));
  const occupied=boxes.slice();
  const center=root.querySelector<HTMLElement>(".bf-center");
  if(center)occupied.push({x:(width-center.offsetWidth)/2,y:(height-center.offsetHeight)/2,w:center.offsetWidth,h:center.offsetHeight});
  for(const el of Array.from(root.querySelectorAll<HTMLElement>(".bf-bubble")).reverse()){
    const card=boxes[cards.findIndex(x=>x.dataset.seat===el.dataset.speaker)];
    if(!card)continue;
    const w=el.offsetWidth,h=el.offsetHeight;
    const x=card.x+card.w/2-w/2,y=card.y+card.h/2-h/2;
    const options=[[card.x+card.w+16,y],[card.x-w-16,y],[x,card.y+card.h+12],[x,card.y-h-12]];
    const at=options.map(([x,y])=>({x:Math.max(2,Math.min(width-w-2,x)),y:Math.max(3,Math.min(height-h-3,y)),w,h}))
      .find(a=>occupied.every(o=>a.x+w+6<=o.x||o.x+o.w+6<=a.x||a.y+h+6<=o.y||o.y+o.h+6<=a.y));
    el.style.visibility=at?"visible":"hidden";
    if(at){el.style.left=at.x+"px";el.style.top=at.y+"px";el.dataset.dock=at.x<card.x?"left":"right";occupied.push(at)}
  }
}
const USABLE_KIND_LABEL: Record<string, string> = {
  heal: "疗伤",
  qi: "回气",
  dispel: "宁神",
  shield: "护体",
  damage: "伤敌",
  break: "破守",
};
function isUsableItem(item?: FieldView["bag"][number]) {
  if (item && plainConsumable(item)) return true;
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
export function FormationStage({
  initial,
  sagaId,
  onClose,
  onChange,
  backdrop,
  request = fetch,
  training,
}: {
  initial: FieldView;
  sagaId: string;
  onClose: () => void;
  onChange?: (b?: BattleRecord) => void;
  backdrop?: string;
  request?: typeof fetch;
  training?: {style:string; change:(s:string)=>void};
}) {
  const [tip,setTip] = useState<{x:number;y:number;above:boolean;text:string}|null>(null);
  const showTip = (node:EventTarget | null)=>{
    const button=node instanceof Element ? node.closest<HTMLElement>("[data-tip]") : null;
    if(!button?.dataset.tip){ setTip(null);return; }
    const r=button.getBoundingClientRect();
    const above=r.top>140;
    setTip({x:Math.max(135,Math.min(innerWidth-135,r.left+r.width/2)),y:above?r.top-9:r.bottom+9,above,text:button.dataset.tip});
  };
  const [f, set] = useState(initial),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [sound, mute] = useState(true),
    [fx, setFx] = useState(() => {
      try {
        return !!training || typeof window === "undefined" || localStorage.getItem("nf-battle-fx") !== "off";
      } catch {
        return true;
      }
    }),
    [showNumbers, setShowNumbers] = useState(() => {
      try {
        return typeof window === "undefined" || localStorage.getItem("nf-battle-numbers") !== "off";
      } catch {
        return true;
      }
    }),
    [stance, setStance] = useState<BattleStance>("steady");
  const board=useRef<HTMLElement>(null);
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
  const [healHp, setHealHp] = useState<Record<string, number> | null>(null);
  const [hpHitTarget, setHpHitTarget] = useState<string>("");
  const [wardFlashTarget, setWardFlashTarget] = useState<string>("");
  const [growthNotice, setGrowthNotice] = useState<{ key: string; target: string; text: string; kind: "max" | "outfit" } | null>(null);
  const [hitPop, setHitPop] = useState<{
    key: string;
    target: string;
    text: string;
    kind: "hit" | "break" | "counter" | "guard" | "evade";
  } | null>(null);
  const trailTimersRef = useRef<number[]>([]);
  const playedRevisionRef = useRef<number>(initial.revision);
  const prevFieldSnapRef = useRef<Record<string, { hp: number; max: number; maxQi: number; portrait: string }>>(
    Object.fromEntries(
      initial.fighters.map((p) => [p.name, { hp: p.hp, max: p.max, maxQi: p.maxQi ?? 40, portrait: p.portrait }]),
    ),
  );
  const contact = contactQueue[0] || null;
  const settlement = useRef<{ battle?: BattleRecord } | null>(null);
  // 父级刷新擂台或章节会卸载舞台，等最后一镜回位再交还控制。重播不创建新结算。
  useEffect(() => {
    if (contact || !settlement.current) return;
    const pending = settlement.current;
    settlement.current = null;
    onChange?.(pending.battle);
  }, [contact, f.revision, onChange]);
  // 切屏先完整播完。用当前镜头的对象身份判定，跳镜及连续大招都不会偷跑一帧。
  const [armed, arm] = useState<Contact | null>(null);
  const ultArmed = !contact?.move.ultimate || armed === contact;
  useEffect(() => {
    if (!contact?.move.ultimate) return;
    const t = window.setTimeout(() => arm(contact), ULTIMATE_TIMING.cutinMs);
    return () => window.clearTimeout(t);
  }, [contact]);
  const [finished, finish] = useState<Contact | null>(null);
  const replayTape = useRef<Contact[]>([]);
  const clearTrailTimers = () => {
    trailTimersRef.current.forEach((id) => window.clearTimeout(id));
    trailTimersRef.current = [];
  };
  useEffect(() => () => clearTrailTimers(), []);
  const stopPlayback = () => {
    clearTrailTimers();
    replayTape.current = [];
    setContactQueue([]);
    setDisplayHp(null);
    setTrailHp(null);
    setHealHp(null);
    setHitPop(null);
    setHpHitTarget("");
    setWardFlashTarget("");
    arm(null);
    finish(null);
  };
  const toggleNumbers = () => {
    const next = !showNumbers;
    try {
      localStorage.setItem("nf-battle-numbers", next ? "on" : "off");
    } catch {}
    setShowNumbers(next);
  };
  const toggleFx = () => {
    const next = !fx;
    try {
      if (!training) localStorage.setItem("nf-battle-fx", next ? "on" : "off");
    } catch {}
    if (!next) stopPlayback();
    setFx(next);
  };
  const grace=useReleaseGrace(f.revision);
  const next = contactQueue[1];
  const gap = contact?.replay && next && next.roundIndex !== contact.roundIndex ? ROUND_GAP_MS : 50;
  useEffect(() => {
    if (!contact || contact !== finished) return;
    const timer = window.setTimeout(() => {
      setHitPop(null);
      if (next) setContactQueue((prev) => prev[0] === contact ? prev.slice(1) : prev);
      else stopPlayback();
    }, gap);
    return () => window.clearTimeout(timer);
  }, [contact, next, finished, gap]);
  const handleHit = (beat=1,total=1) => {
    if (!contact?.move.target) return;
    const targetName = contact.move.target;
    // 服务端整招只结算一次，前端按接触点分配整数伤害。重演不触碰实战血量。
    const damage=contact.move.damage||0;
    const cumulative=(i:number)=>Math.round(damage*Math.pow(i/total,1.28));
    const dmg=cumulative(beat)-cumulative(beat-1);
    const phase = contact.move.phase;
    const response = responseOf(contact.move);
    const kind = response === "footwork" || response === "dodge" ? "evade"
      : response === "break" || response === "guard" ? response
      : phase === "counter" ? "counter" : "hit";
    const text =
      total>1 ? beat===total?"合击 −"+damage : beat+"击 −"+cumulative(beat) :
      response === "graze" ? `擦中 −${dmg}` :
      kind === "evade"
        ? contact.move.effects?.step ? "移步" : response === "footwork" ? "身法" : "闪身"
        : kind === "break"
          ? `破防 −${dmg}`
          : kind === "counter"
            ? `反击 −${dmg}`
            : kind === "guard"
              ? dmg > 0 ? `招架 −${dmg}` : "招架"
              : dmg > 0 ? `−${dmg}` : "";
    if (text) {
      setHitPop({ key: contact.id, target: targetName, text, kind });
    }
    if (contact.move.effects?.guardArt && Number(contact.move.effects?.absorbed) > 0) {
      setWardFlashTarget(targetName);
      const wId = window.setTimeout(() => {
        setWardFlashTarget((cur) => (cur === targetName ? "" : cur));
      }, 520);
      trailTimersRef.current.push(wId);
    }
    if (dmg > 0 && !contact.replay) {
      if(beat>1)clearTrailTimers();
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
  // 跳镜复用开播时的完整队列，按原回合编号留停顿，跳过不能播放的空回合。
  const isPlayableMove = (m: FieldView["rounds"][number]["moves"][number]) =>
    Boolean(m.target && impactOf(m) !== "quiet") || quietBeat(m) !== null;
  const buildReplay = (rounds: FieldView["rounds"]): Contact[] => {
    const queue: Contact[] = [];
    for (const r of rounds) {
      const moves = (r.moves || []).filter(isPlayableMove);
      moves.forEach((m, idx) => {
        queue.push({
          id: `replay-${r.index}-${idx}-${queue.length}`,
          move: m.target ? m : { ...m, target: m.actor },
          art: m.signature?.art || m.move,
          visual: visualFor(m.signature?.art || m.move, impactOf(m), m.effects?.fx, () => 0),
          revision: f.revision,
          stepIndex: queue.length,
          totalSteps: 0,
          sound,
          fx: true,
          duration: contactDuration(m),
          replay: true,
          roundIndex: r.index,
        });
      });
    }
    return queue.map((c) => ({ ...c, totalSteps: queue.length }));
  };
  const seekReplay = (index: number) => {
    const queue = replayTape.current;
    if (!queue[index] || (contact && !contact.replay)) return;
    clearTrailTimers();
    setHitPop(null);
    arm(null);
    finish(null);
    setContactQueue(queue.slice(index));
  };
  const playReplay = (rounds: FieldView["rounds"]) => {
    if (!fx || busy || contactQueue.length > 0) return;
    replayTape.current = buildReplay(rounds);
    seekReplay(0);
  };
  const replayRound = (r: FieldView["rounds"][number]) => playReplay([r]);
  const replayAll = () => playReplay(f.rounds || []);
  const canReplay = (r: FieldView["rounds"][number]) =>
    fx && !busy && contactQueue.length === 0 && (r.moves || []).some(isPlayableMove);
  const replayableCount = (rounds: FieldView["rounds"]) =>
    rounds.reduce((n, r) => n + (r.moves || []).filter(isPlayableMove).length, 0);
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
  const paused=!!(f.parley||f.displaced);
  const disabled = paused || !turn || busy || !!contact,
    slots = formationSlots(f.fighters.length, f.fighters);
  // 旧档也只能显示和重拟本人的宣言。
  const [ultLines, setUltLines] = useState(() => ownUltimate(f));
  const [ultBusyName, setUltBusyName] = useState<string | null>(null);
  const [creating,setCreating]=useState(false);
  const [inspiration,setInspiration]=useState("");
  const [forgeError,setForgeError]=useState("");
  const [baseArt,setBaseArt]=useState("");
  useEffect(() => {
    const current=ownUltimate(f);
    setUltLines(prev=>me && prev[me.name]?.drafted && !current[me.name]?.drafted ? prev : current);
  }, [f.revision]);
  const askUltimate = async (name: string, opts: { regen?: boolean; newArt?: string; occasion?: string; form?:string; technique?:boolean } = {}) => {
    if (!name || name !== me?.name || ultBusyName) return;
    setUltBusyName(name);
    setForgeError("");
    try {
      const r = await request("/api/game/ultimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sagaId,
          name,
          regenerate: !!opts.regen,
          ...(opts.technique?{createTechnique:true,form:opts.form,inspiration:inspiration.trim()}:{}),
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
            drafted: j.drafted !== false,
            signature:readSignature(j.signature,j.art) ||
              (!opts.newArt && prev[name]?.signature ? {...prev[name].signature!,line:j.line} : undefined),
          },
        }));
        if(opts.regen){setCreating(false);setInspiration("")}
      }else if(opts.regen)setForgeError(j?.error || "招式未成，旧招仍在。");
    } catch {
      if(opts.regen)setForgeError("暂时无法悟招，旧招仍在。");
    } finally {
      setUltBusyName(null);
    }
  };
  // 绝技仅由本人明确选择，不在进场时自动覆盖。
  // 空串是明确选择的徒手。刚进场和只看目标时都不出招。
  const aiming = selectedSkill !== null && !disabled && !f.footwork?.includes(skill);
  const canHit = (id: string) => aiming && (!reply || reply.actor === id) && foes.some(p => p.id === id);
  const last = f.rounds.at(-1),
    hit = contact && ultArmed && hitPop?.key === contact.id ? contact.move : undefined,
    chosen = f.bag.find((i) => i.name === item) || f.bag[0];
  // 当前说话者独占气泡。发出指令即呈现自己的原话，响应抵达后交给对方。
  const [outgoing,voice]=useState("");
  const lines=paused?[]:outgoing&&me?[{id:me.id,name:me.name,words:outgoing}]:(f.dialogue||[]).slice(-1);
  const send = async (cmd: Cmd) => {
    if (flight.current || (contact && cmd.kind !== "stop")) return;
    if (cmd.kind!=="read") setCreating(false);
    if (contact) stopPlayback();
    flight.current = true;
    setTip(null);
    retry.current=cmd;
    const speech=cmd.kind==="say"?cmd.text:!f.spent.say&&["attack","respond","defend","run","footwork"].includes(cmd.kind)?text.trim():"";
    voice(speech||"");
    lock(true);
    fail("");
    try {
      const res = await request(arena ? "/api/game/world/arena" : "/api/game/battle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(arena ? { op: "exchange" } : { action: "exchange", sagaId }),
          sessionId: f.sessionId,
          battleId: f.id,
          revision: f.revision,
          ...cmd,
          ...(!f.spent.say && text.trim() && ["attack","respond","defend","run","footwork"].includes(cmd.kind) ? {speech:text.trim()} : {}),
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.field) throw Error(j.error || "未能出手");
      const prevHp = Object.fromEntries(f.fighters.map((p) => [p.name, p.hp]));
      const lastRoundIdx = last?.index ?? 0;
      retry.current=null;
      set(j.field);
      if(cmd.kind==="attack" && stance==="heavy" && ultimateReady(me?.momentum))setStance("steady");
      if (cmd.kind === "rename") rename("");
      if (cmd.kind === "say" || cmd.kind === "unmask") say("");
      if (!["read", "rename", "say", "bag"].includes(cmd.kind)) {
        write("");
        learn(null);
        rename("");
        say("");
        const next:FieldView=j.field;
        const isFreshRevision = next.revision > playedRevisionRef.current;
        if (isFreshRevision) playedRevisionRef.current = next.revision;
        const prevSnap = prevFieldSnapRef.current;
        const healEntries: Record<string, number> = {};
        let foundGrowth: { key: string; target: string; text: string; kind: "max" | "outfit" } | null = null;
        for (const p of next.fighters) {
          const old = prevSnap[p.name];
          if (old) {
            if (p.hp > old.hp) healEntries[p.name] = old.hp;
            if (p.max > old.max) foundGrowth = { key: `${next.revision}-max-${p.name}`, target: p.name, text: `气血上限 +${p.max - old.max}`, kind: "max" };
            else if ((p.maxQi ?? 40) > old.maxQi) foundGrowth = { key: `${next.revision}-qi-${p.name}`, target: p.name, text: `内功上限 +${(p.maxQi ?? 40) - old.maxQi}`, kind: "max" };
            else if (p.portrait && old.portrait && p.portrait !== old.portrait) foundGrowth = { key: `${next.revision}-outfit-${p.name}`, target: p.name, text: "换装", kind: "outfit" };
          }
          prevSnap[p.name] = { hp: p.hp, max: p.max, maxQi: p.maxQi ?? 40, portrait: p.portrait };
        }
        if (Object.keys(healEntries).length > 0) setHealHp(healEntries);
        if (foundGrowth) setGrowthNotice(foundGrowth);
        const moves = isFreshRevision
          ? next.rounds
              .filter((r) => r.index > lastRoundIdx)
              .flatMap((r) => r.moves)
              .filter(isPlayableMove)
          : [];
        if (fx && moves.length) {
          clearTrailTimers();
          const queue: Contact[] = moves.map((m, idx) => {
            const art = m.signature?.art || (m.actor === me?.name && cmd.skill ? cmd.skill : m.move);
            const visual = visualFor(art, impactOf(m), m.effects?.fx, () => 0);
            return {
              id: `${next.revision}-${idx}`,
              move: m.target ? m : { ...m, target: m.actor },
              art,
              visual,
              revision: next.revision,
              stepIndex: idx,
              totalSteps: moves.length,
              sound,
              fx: true,
              duration: contactDuration(m),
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
        if (Object.keys(healEntries).length > 0) {
          const hId = window.setTimeout(() => setHealHp(null), 520);
          trailTimersRef.current.push(hId);
        }
        if (foundGrowth) {
          const gId = window.setTimeout(() => setGrowthNotice(null), 1100);
          trailTimersRef.current.push(gId);
        }
      }
      if (j.field.result && cmd.kind !== "read") settlement.current = { battle:j.battle };
    } catch (e) {
      fail(e instanceof Error ? e.message : "未能出手");
    } finally {
      flight.current = false;
      voice("");
      lock(false);
    }
  };
  useEffect(() => {
    show(true);
    if (!initial.result && (!arena || !initial.bag.length)) void send({ kind: "read" });
  }, []);
  useEffect(() => {
    if (paused || !visible || !active || busy || turn || error || reply || contactQueue.length > 0) return;
    const t = setTimeout(() => void send({ kind: "advance" }), f.notice?.length || (!f.revision && f.venue==="street") ? 2200 : 520);
    return () => clearTimeout(t);
  }, [paused,visible, active, busy, turn, error, reply, f.revision, contactQueue.length]);
  useEffect(() => {
    if (!f.notice?.length) return;
    const id = setTimeout(() => ack(f.revision), 2300);
    return () => clearTimeout(id);
  }, [f.revision]);
  useEffect(()=>{
    const el=board.current;
    if(!el)return;
    arrangeSpeech(el);
    if(typeof ResizeObserver==="undefined")return;
    const observer=new ResizeObserver(()=>arrangeSpeech(el));
    observer.observe(el);
    el.querySelectorAll(".bf-piece,.bf-center,.bf-bubble").forEach(x=>observer.observe(x));
    return ()=>observer.disconnect();
  },[visible,f.revision,seen,aiming]);
  const chooseTarget = (id: string) => {
    if (!foes.some(p => p.id === id)) return;
    pick(id);
    if (!canHit(id)) return;
    const move = { skill, stance, note: note.trim() || undefined };
    if (reply) void send({ kind: "respond", choice: "counter", ...move });
    else void send({ kind: "attack", target:id, ...move });
  };
  const quick = (kind: string) => {
    if(kind==="attack" && foes.length>1 && !foes.some(p=>p.id===picked)){learn(skill);open(0);return}
    void send({ kind, target: target?.id, stance: kind === "attack" ? stance : undefined, note:note.trim() || undefined,
      skill:kind === "attack" || (kind === "run" && f.footwork?.includes(skill)) ? skill : "" });
  };
  const bag = (op: string, name = chosen?.name) =>
    void send({
      kind: "bag",
      ...(arena ? { bagOp: op } : { op }),
      item: name,
      ...(target ? { target: target.id } : {}),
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
  const ultimateArt=me && ultLines[me.name]?.art;
  const readyArt=ultimateArt && (ultimateArt==="直拳"||f.skills.includes(ultimateArt)) && !f.footwork?.includes(ultimateArt) && !f.blockedSkills?.[ultimateArt] ? ultimateArt : "";
  const signature=me && readyArt ? readSignature(ultLines[me.name]?.signature,readyArt) : undefined;
  const canForge=["直拳",...f.skills.filter(x=>x!=="直拳"&&!f.footwork?.includes(x)&&effectOf(x).force>0)];
  const fullCharge=ultimateReady(me?.momentum);
  const lacksQi=readyArt!=="直拳" && !!readyArt && (me?.qi??40)<8;
  const pane = f.notice?.length && seen !== f.revision;
  if (!visible) return null;
  return createPortal(
    <section
      className="bf-stage"
      onPointerOver={e=>showTip(e.target)}
      onPointerLeave={()=>setTip(null)}
      onFocus={e=>showTip(e.target)}
      onBlur={()=>setTip(null)}
      onKeyDown={e=>{ if(e.key==="Escape"){ setTip(null); if(contact) stopPlayback(); } }}
      onScrollCapture={()=>setTip(null)}
      role="dialog"
      aria-modal="true"
      aria-label={f.gate || f.fighters.length === 9 ? "山门战阵" : "八方战阵"}
      data-seats={f.fighters.length}
      data-revision={f.revision}
      data-fx={fx ? "on" : "off"}
      data-numbers={showNumbers ? "on" : "off"}
      data-venue={f.venue}
    >
      {landscape ? (
        <div className="bf-scene" data-image={background}>
          <EncounterScenery kind={landscape} />
        </div>
      ) : (
        <img className="bf-scene" src={background} alt="" />
      )}
      {tip && <div role="tooltip" className="bf-help" data-above={tip.above} style={{left:tip.x,top:tip.y}}>{tip.text}</div>}
      <header>
        {training && <select aria-label="试招陪练" disabled={busy || !!contact} data-tip="切换陪练会重新开局。"
          value={training.style} onChange={e=>training.change(e.target.value)}>
          <option value="bold">好胜 · 陆云</option><option value="patient">谨慎 · 陆云</option><option value="formal">拘礼 · 陆云</option>
        </select>}
        <strong>{f.place || (arena ? "地下擂台" : "野外")}</strong>
        <span>{f.clock}</span>
        {f.stock && <span role="status">保底演出中</span>}
        <nav>
          {f.queue.map((id) => (
            <span key={id}>{get(id)?.name}</span>
          ))}
        </nav>
        {error && retry.current && <button disabled={busy} onClick={()=>retry.current&&void send(retry.current)}>重试</button>}
        {contact && <button className="bf-skip-btn" onClick={stopPlayback}>跳过</button>}
        <button className="bf-num-btn" aria-pressed={showNumbers} onClick={toggleNumbers}>{showNumbers ? "数字开" : "数字关"}</button>
        <button className="bf-fx-btn" aria-pressed={fx} onClick={toggleFx}>{fx ? "特效开" : "特效关"}</button>
        <button onClick={() => mute(!sound)}>{sound ? "静音" : "开声"}</button>
        {active && !paused && !f.revision && turn && f.venue==="spar" && f.fighters.length===2 &&
          <button disabled={busy} onClick={()=>void send({kind:"stop"})}>停手</button>}
        {active && !paused && !arena && f.venue==="street" && <button disabled={busy||!!contact||!me?.hp||me?.out} onClick={()=>void send({kind:"parley"})}>喊停{f.crowd?.length?" · "+f.crowd.length+"人旁观":""}</button>}
        {active && !paused && !arena && f.fighters.length===2 && (
          <button disabled={disabled||(!f.offer&&f.spent.say)} onClick={() => void send(f.offer?{kind:"agree"}:{ kind: "say",text:"且慢，咱们罢手谈谈。",target:target?.id })}>
            {f.offer?"同意罢手":"求和"}
          </button>
        )}
        <button disabled={busy || (!!contact && !contact.replay && !!f.result)} onClick={onClose}>
          收起
        </button>
      </header>
      {paused && !contact && <BattleCouncil field={f} busy={busy} error={error} send={send}/>}
      <div className="bf-body" inert={paused}>
        <aside className="bf-quick" aria-label="执行动作">
          {quickActions.map(([kind, label, icon]) => (
            <button
              key={kind}
              data-tip={hints[kind]}
              disabled={disabled || !!reply || (kind === "attack" && !!f.footwork?.includes(skill))}
              onClick={() => quick(kind)}
            >
              <ActionIcon name={icon} />
              {label}
            </button>
          ))}
        </aside>
        <main ref={board} data-moving={!!contact} style={{ "--contact-duration": contact?.duration + "ms" } as CSSProperties}>
          {f.fighters.map((p, i) => {
            const impact = hit?.target === p.name;
            const shownHp = displayHp && displayHp[p.name] !== undefined ? displayHp[p.name] : p.hp;
            const shownTrail = trailHp && trailHp[p.name] !== undefined ? trailHp[p.name] : shownHp;
            const healFrom = healHp && healHp[p.name] !== undefined ? healHp[p.name] : null;
            const hpPct = p.max > 0 ? Math.max(0, Math.min(100, (100 * shownHp) / p.max)) : 0;
            const trailPct = p.max > 0 ? Math.max(hpPct, Math.min(100, (100 * shownTrail) / p.max)) : 0;
            const healPct = healFrom !== null && p.max > 0 ? Math.max(0, Math.min(100, (100 * healFrom) / p.max)) : hpPct;
            const qiMax = p.maxQi ?? 40;
            const qiVal = Math.max(0, Math.min(qiMax, p.qi ?? 40));
            const qiPct = qiMax > 0 ? Math.max(0, Math.min(100, (100 * qiVal) / qiMax)) : 0;
            const mom = p === me ? p.momentum || 0 : 0;
            const stateTag = p.exposed
              ? { kind: "exposed", text: "破绽" }
              : mom >= 1
                ? { kind: "momentum", text: ultimateReady(mom) ? "势·满" : "势·一" }
                : null;
            const popForMe = hitPop && hitPop.target === p.name ? hitPop : null;
            const growthForMe = growthNotice && growthNotice.target === p.name ? growthNotice : null;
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
                data-ward-flash={wardFlashTarget === p.name ? "true" : undefined}
                data-outfit-fade={growthForMe?.kind === "outfit" ? "true" : undefined}
                title={canHit(p.id) ? (f.aliases[skill] || skill || "徒手") + " · " + p.name : undefined}
                data-out={p.out || !shownHp}
                data-motion={impact ? responseOf(hit) : undefined}
                data-engaged={contact && ultArmed && (contact.move.actor === p.name || contact.move.target === p.name) ? "true" : undefined}
                key={p.id}
                onClick={() => {
                  if (foes.includes(p)) chooseTarget(p.id);
                  else if (!p.masked) requestCharacterCard(p.name);
                }}
              >
                {popForMe && (
                  <span key={`pop-${popForMe.key}-${popForMe.text}`} className="bf-hit-pop" data-kind={popForMe.kind}>
                    {maskDamageText(popForMe.text, showNumbers)}
                  </span>
                )}
                {growthForMe && growthForMe.kind === "max" && (
                  <span key={growthForMe.key} className="bf-growth-pop">
                    {growthForMe.text}
                  </span>
                )}
                <span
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
                  {stateTag && !p.out && shownHp > 0 && (
                    <span className="bf-state-tag" data-kind={stateTag.kind}>
                      {stateTag.text}
                    </span>
                  )}
                  <small>
                    {p.out
                      ? "已退"
                      : !shownHp
                        ? f.venue === "spar" ? "收手" : "倒地"
                        : p.guard
                          ? "守"
                          : p === actor
                            ? "先手"
                            : p.covered || p.masked
                              ? "蒙面"
                              : p === me
                                ? "我"
                                : p.side === me?.side
                                  ? "友"
                                  : "敌"}
                  </small>
                </span>
                <b>{p.name}</b>
                {p.readyFootwork && <span className="bf-step-tag">待闪</span>}
                {!!p.conditions?.length&&shownHp>0&&!p.out&&<span className="bf-conditions"
                  aria-label={p.name+"的状态"} title={p.conditions.map(t=>t.kind+" · 余"+t.remaining+"次行动").join("，")}>
                  {p.conditions.map(t=><span key={t.kind}>{t.kind}{t.remaining}</span>)}
                </span>}
                <i>
                  <span className="bf-hp-trail" style={{ width: trailPct + "%" }} />
                  {healFrom !== null && hpPct > healPct && (
                    <span className="bf-hp-heal" style={{ left: healPct + "%", width: hpPct - healPct + "%" }} />
                  )}
                  <u style={{ width: hpPct + "%" }} />
                  <span className="bf-hp-num">{shownHp}/{p.max}</span>
                </i>
                {p===me && <span className="bf-vitals" aria-label="战中气血与内功">
                  <span className="bf-qi-bar" aria-hidden="true"><b style={{ width: qiPct + "%" }} /></span>
                  <span>气 {qiVal}/{qiMax}</span>
                </span>}
              </button>
            );
          })}
          {contact?.move.ultimate && !ultArmed && (
            <div className="bf-ult-stage">
              <UltimateCutin
                key={contact.id}
                fx={fx}
                sound={sound}
                reaction={responseOf(contact.move)}
                opponent={f.fighters.find((p) => p.name === contact.move.target)?.portrait}
                plan={planUltimate({ move: contact.move, tone: contact.move.signature?.tone || effectOf(contact.art).tone })!}
                portrait={f.fighters.find((p) => p.name === contact.move.actor)?.portrait}
              />
            </div>
          )}
          {contact && fx && ultArmed && (
            <ArtImpact
              key={contact.id}
              contact={contact}
              field={f}
              onHit={handleHit}
              onFinish={() => finish(contact)}
            />
          )}
          {/* 阵前对话贴到说话人旁边，中间那块只留推演正文（2027-01-02） */}
          {lines.length > 0 && (
            <div className="bf-bubbles" aria-label="阵前对话" aria-live="polite">
              {lines.map((line) => {
                const seat = f.fighters.find((p) => p.id === line.id);
                if(!seat)return null;
                return (
                  <p
                    key={line.id}
                    className="bf-bubble"
                    data-self={line.id === me?.id}
                    data-side={seat?.side}
                    data-speaker={line.id}
                  >
                    <b>{line.name}</b>
                    <span>「{line.words}」</span>
                  </p>
                );
              })}
            </div>
          )}
          <article className="bf-center" data-targeting={aiming}>
            {pane ? (
              f.notice?.map((n) => (
                <div className="bf-news" key={n.id} role="status">
                  <img src={get(n.id)?.portrait} alt="" />
                  {n.text}
                </div>
              ))
            ) : (
              <>
                <h2>{outgoing && busy ? (skill||"静候回应") : aiming ? (reply ? "请选择来敌" : "请选择一个对手")
                  : f.result || (reply ? "接招" : actor?.name + " · 出招")}</h2>
                {aiming ? <p>{fullCharge && !lacksQi && stance==="heavy" && skill===readyArt && signature ? signature.title : f.aliases[skill] || skill || "徒手"} · {reply ? "对轰" : stances[stance].label}</p> :
                  <p aria-live="polite">{last?.moves.length ? last.moves.map(m=>[m.move,m.effect,m.damage? "−"+m.damage:""].filter(Boolean).join(" ")).join("　") :
                    last?.narration?.replace(/[^。！？]*?道：「[^」]*」/g,"").replace(/「[^」]+」/g,"")}</p>}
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
            {me && f.venue!=="arena" && f.hasMask!==undefined && (
              <button type="button" disabled={disabled||!!reply||!f.hasMask}
                title={!f.hasMask?"可在黑市巷口购置面具":me.covered?"摘下面具，收回行囊":"戴上面具"}
                onClick={()=>{if(f.hasMask&&!disabled&&!reply)void send({kind:"mask",op:me.covered?"remove":"wear"})}}>{me.covered?"摘面":"戴面"}</button>
            )}
            {target?.covered && (
              <>
                <button
                  disabled={disabled || !!reply}
                  onClick={() => void send({ kind: "unmask", target: target.id, method: "pull" })}
                >
                  扯面
                </button>
                {target.masked && <>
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
                </button></>}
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
                  <section className="bf-ultimate" aria-label="我的必杀技">
                    <div className="bf-ultimate-h">
                      <span>必杀{signature ? " · "+signature.form : ""}</span>
                      {!training && <button type="button" className="bf-inscribe" aria-expanded={creating}
                        disabled={!!ultBusyName||!!contact||!active||busy}
                        onClick={()=>{setCreating(v=>!v);setForgeError("");setBaseArt(readyArt||canForge[0]||"")}}>
                        {ultBusyName===me.name ? "领悟中…" : creating ? "收起招谱" : "悟招"}
                      </button>}
                    </div>
                    {!creating && <button type="button" className="bf-charge" aria-label="施展必杀"
                      data-full={fullCharge&&!lacksQi} disabled={!readyArt||!fullCharge||lacksQi||disabled||!!reply||!!ultBusyName}
                      data-tip={signature ? signatureForms[signature.form]+" 源自"+signature.art+"。" : "攒足两势，再点对手出招。"}
                      onClick={()=>{setStance("heavy");learn(readyArt==="直拳"?"":readyArt);fail("");}}>
                      {readyArt && <ArtPlate name={readyArt} small signature={signature} className="bf-glyph"/>}
                      <span>{signature?.title || readyArt || "重选根基"}{lacksQi?" · 气不足":fullCharge ? " · 出招" : ""}</span>
                      <span aria-label={"战势"+(me.momentum||0)+"点"}>{Array.from({length:chargeFull(me as {momentumMax?:unknown})},(_,i)=>i+1).map(n=><i key={n} data-lit={(me.momentum||0)>=n}/>)}</span>
                    </button>}
                    {creating && <div className="bf-forge">
                      {canForge.length>0 ? <>
                        <select aria-label="绝技根基" value={baseArt} disabled={!!ultBusyName} onChange={e=>setBaseArt(e.target.value)}>
                          {canForge.map(art=><option key={art} value={art}>{art}</option>)}
                        </select>
                        <div>{Object.entries(signatureForms).map(([form,desc])=><button key={form} type="button" data-tip={desc}
                          disabled={!!ultBusyName||!baseArt||busy||!active} onClick={()=>void askUltimate(me.name,{technique:true,form,newArt:baseArt,regen:true,occasion:"换招"})}>{form}</button>)}</div>
                        <input aria-label="招意" placeholder="招意选填 · 如潮退后再起" value={inspiration} disabled={!!ultBusyName}
                          maxLength={100} onChange={e=>setInspiration(e.target.value)}/>
                        {signature && <small>{signature.art} · {signatureForms[signature.form]}</small>}
                        <button type="button" disabled={!!ultBusyName||!baseArt||busy||!active}
                          onClick={()=>void askUltimate(me.name,{technique:true,newArt:baseArt,regen:true,occasion:"换招"})}>
                          {ultBusyName ? "揣摩中…" : signature ? "改创绝技" : "领悟绝技"}
                        </button>
                      </> : <small>尚无可研习的攻击功法</small>}
                      <button type="button" disabled={!!ultBusyName||busy||!active}
                        onClick={()=>void askUltimate(me.name, { regen:true,occasion:"重写" })}>换一句</button>
                      {forgeError && <small role="alert">{forgeError}</small>}
                    </div>}
                    {!creating && <em title={signature?.scene}>{ultLines[me.name].line}</em>}
                    {!creating && signature && <small className="bf-signature-desc">{signatureForms[signature.form]}</small>}
                    {!creating && forgeError && <small className="bf-forge-error">{forgeError}</small>}
                  </section>
                )}
                <h3 className="bf-category">进攻架势</h3>
                <div className="bf-stance-bar" role="group" aria-label="进攻架势">
                  {stanceOrder.map((s) => {
                    const full = s === "heavy" && ultimateReady(me?.momentum);
                    return <button key={s} data-stance={s} aria-pressed={stance===s}
                      data-tip={full ? hints.ultimate : hints[s]} disabled={disabled || !!reply}
                      onClick={()=>setStance(s)}>
                      {stances[s].label}{full ? " · 大招" : ""}
                    </button>;
                  })}
                </div>
                <h3 className="bf-category">攻击招式</h3>
                <div className="bf-arts" role="group" aria-label="攻击招式">
                  {["", ...f.skills.filter(s=>!f.footwork?.includes(s))].map((s) => (
                    <button
                      key={s}
                      aria-label={(f.aliases[s] || s || "徒手")+(f.blockedSkills?.[s]?" · "+f.blockedSkills[s]:"")}
                      aria-pressed={selectedSkill === s}
                      data-tip={f.blockedSkills?.[s] || (s ? effectOf(s).description : "徒手直拳，不耗真气。")}
                      disabled={disabled || !!f.blockedSkills?.[s]}
                      onClick={() => {
                        learn(selectedSkill === s ? null : s);
                        fail("");
                        rename("");
                      }}
                    >
                      <ArtPlate name={s||"直拳"} small className="bf-glyph"/>
                      <span>{f.aliases[s] || s || "徒手"}<small>{artIdentity(s||"直拳").use}{f.blockedSkills?.[s] && " · " + f.blockedSkills[s]}</small></span>
                    </button>
                  ))}
                </div>
                {!!f.guardArts?.length && <div className="bf-wards">
                  <span>护体</span>{f.guardArts.map(art=><button key={art} aria-pressed={art===me?.readyWard} data-tip={effectOf(art).description+"。以这门功法格挡。"}
                    disabled={disabled||!!reply && dest!==me} onClick={()=>void send(reply ? {kind:"respond",choice:"block",skill:art,note} : {kind:"defend",skill:art,note})}>
                    <ArtPlate name={art} small className="bf-glyph"/>{art} · 防御</button>)}
                </div>}
                {!!f.footwork?.length && <>
                  <h3 className="bf-category">身法 · 闪避与脱身</h3>
                  <div role="group" aria-label="身法" className="bf-steps">
                    {f.footwork.map(s => <div key={s}>
                      <button data-tip={reply ? "踏步闪身。封路和重招会压缩闪避机会。" : "提前移步，下一次顺势闪避更容易。"}
                        disabled={disabled || (!!reply && dest !== me)}
                        onClick={()=>void send(reply ? {kind:"respond",choice:"dodge",skill:s,note} : {kind:"footwork",skill:s,note,target:target?.id})}>
                        <ArtPlate name={s} small className="bf-glyph"/>{f.aliases[s] || s}<small aria-hidden="true">{reply ? "闪身" : "移步"}</small>
                      </button>
                      <button data-tip={hints.escape} disabled={disabled}
                        aria-label={s+"脱身"} onClick={()=>void send(reply ? {kind:"respond",choice:"run",skill:s,note} : {kind:"run",skill:s})}>脱身</button>
                    </div>)}
                  </div>
                </>}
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
                      <span>{USABLE_KIND_LABEL[(chosen as any).usable?.kind] || "消耗品"}</span>
                    )}
                    {isMedicineItem(chosen) && <span>药</span>}
                    {isWeaponItem(chosen) && <span>兵</span>}
                  </div>
                )}
                <fieldset disabled={disabled || f.spent.bag}>
                  <button data-tip={hints.show} disabled={!chosen} onClick={() => bag("show")}>
                    展示
                  </button>
                  <button data-tip={chosen && plainConsumable(chosen) ? "取用一份。对手能看见。" : hints.use} disabled={!chosen || !isUsableItem(chosen)} onClick={() => bag("use")}>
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
                {last?.observation && <Sighting round={last} />}
              </>
            ) : (
              <div className="bf-history">
                {(f.rounds?.length || 0) > 0 && (
                  <div className="bf-history-head">
                    {contact?.replay && (
                      <div className="bf-scrub">
                        <span>第{contact.roundIndex}回合 · {contact.stepIndex + 1}/{contact.totalSteps}</span>
                        <input
                          type="range"
                          aria-label="战录逐镜"
                          min={1}
                          max={contact.totalSteps}
                          value={contact.stepIndex + 1}
                          disabled={contact.totalSteps < 2}
                          aria-valuetext={`第${contact.roundIndex}回合 · ${contact.move.actor} · ${contact.art}`}
                          onChange={(e) => seekReplay(Number(e.currentTarget.value) - 1)}
                        />
                        <button type="button" className="bf-replay" onClick={stopPlayback}>结束回放</button>
                      </div>
                    )}
                    <button
                      type="button"
                      className="bf-replay bf-replay-all"
                      hidden={!!contact?.replay}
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
                    <div>
                      <p>{r.narration} {r.events?.join(" ")}</p>
                      <Sighting round={r} />
                    </div>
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
            <label><span>方式</span><input
              aria-label="出招方式"
              placeholder={reply ? "选填 · 沉腰卸力" : "选填 · 虚晃、封退路"}
              disabled={disabled}
              maxLength={100}
              value={note}
              onChange={(e) => write(e.target.value)}
            /></label>
            <div className="bf-input">
              <span>喊话</span>
              <input
                aria-label="喊话"
                placeholder="选填 · 随招喊出"
                disabled={disabled || f.spent.say}
                value={text}
                maxLength={140}
                onChange={(e) => say(e.target.value)}
                onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing&&text.trim())void send({kind:"say",text,target:target?.id})}}
              />
              <button
                data-tip="只喊话。想边打边喊，写完直接点对手。"
                disabled={disabled || f.spent.say || !text.trim()}
                onClick={() => void send({ kind: "say", text, target: target?.id })}
              >
                {f.spent.say ? "已言" : "单说"}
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
            document.querySelector<HTMLInputElement>(".bf-notes [aria-label=喊话]")?.focus();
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
        {busy && <span role="status" className="bf-thinking">推演中…</span>}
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
            {me?.readyFootwork && <span className="bf-prepared">{me.readyFootwork} · 待闪</span>}
            {(Object.keys(reactions) as (keyof typeof reactions)[]).map((choice) => (
              <button
                key={choice}
                data-tip={hints[choice]}
                disabled={busy || !!contact || (dest === me && choice === "protect") || (choice === "counter" && !!f.footwork?.includes(skill))}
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
                {choice==="pass" && me?.readyFootwork && dest===me ? "顺势闪身" : dest!==me&&choice==="block"?"防御自身":dest!==me&&choice==="run"?"独自逃跑":reactions[choice]}
              </button>
            ))}
          </>
        ) : (
          <span>{contact && !contact.replay ? contact.move.actor + " · " + contact.move.move + " → " + contact.move.target
            : aiming ? "点红色目标出手" : f.result || (last?.moves.at(-1)?.effects?.feedback as string) ||
              (last?.narration.includes("道：「") ? [me?.name,target?.name].filter(Boolean).join("　对　") : last?.narration) || f.place}</span>
        )}
        {!active && !contact && !arena && (!!f.aftermath?.length || f.hasSettlement) && <BattleAfter key={f.id} sessionId={f.sessionId} battleId={f.id}/>}
      </footer>
    </section>,
    document.body,
  );
}
