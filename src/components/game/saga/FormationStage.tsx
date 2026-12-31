"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formationSlots, reactions, type FieldView } from "@/core/game/battle-formation";
import type { BattleRecord } from "@/core/game/battle-types";
import { requestCharacterCard } from "@/core/game/character-card-bus";
import { silhouetteForCharacter } from "@/core/game/appearance-profile";
import { EncounterScenery } from "./EncounterScenery";
import { wardImage } from "./ward-art";
import { EquipmentSlots } from "./EquipmentSlots";
import { SceneCastRail } from "./SceneCastRail";
import { ArtImpact, useReleaseGrace, type Contact } from "./ArtImpact";
import { effectOf, impactOf, visualFor } from "@/core/game/study-loadout";
import "./formation.css";
import { BattleAfter } from "./BattleAfter";
import { ActionIcon, type ActionIconName } from "./ActionIcon";

const quickActions = [
  ["attack", "攻击", "attack"], ["defend", "防御", "defense"], ["run", "逃跑", "flee"],
] as const;
const reactionIcons = {
  pass: "watch", run: "flee", counter: "clash", block: "defense", protect: "protect",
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
    [sound, mute] = useState(true);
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
  const [contact, showContact] = useState<Contact|null>(null);
  const grace=useReleaseGrace(f.revision);
  useEffect(()=>{
    if (!contact) return;
    const timer=window.setTimeout(()=>showContact(null),1050);
    return ()=>window.clearTimeout(timer);
  },[contact]);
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
      retry.current=null;
      set(j.field);
      if (cmd.kind === "say" || cmd.kind === "unmask") say("");
      if (!["read", "rename", "say", "bag"].includes(cmd.kind)) {
        write("");
        learn(null);
        rename("");
        say("");
        const next:FieldView=j.field;
        const moves=next.rounds.filter(r=>r.index>(last?.index??0)).flatMap(r=>r.moves);
        const move=moves.find(m=>m.target && impactOf(m)!=="quiet");
        if (move) {
          const art=move.actor===me?.name && cmd.skill ? cmd.skill : move.move;
          const visual=visualFor(art,impactOf(move),move.effects?.fx);
          showContact({move,art,visual,revision:next.revision,sound});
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
  useEffect(() => {
    show(true);
    if (!initial.result && (!arena || !initial.bag.length)) void send({ kind: "read" });
  }, []);
  useEffect(() => {
    if (!visible || !active || busy || turn || error || reply) return;
    const t = setTimeout(() => void send({ kind: "advance" }), f.notice?.length ? 2400 : 1450);
    return () => clearTimeout(t);
  }, [visible, active, busy, turn, error, reply, f.revision]);
  useEffect(() => {
    if (!f.notice?.length) return;
    const id = setTimeout(() => ack(f.revision), 2300);
    return () => clearTimeout(id);
  }, [f.revision]);
  const chooseTarget = (id: string) => {
    if (!foes.some(p => p.id === id)) return;
    pick(id);
    if (!canHit(id)) return;
    const move = { skill, note: note.trim() || undefined };
    if (reply) void send({ kind: "respond", choice: "counter", ...move });
    else void send({ kind: "attack", target:id, ...move });
  };
  const quick = (kind: string) =>
    void send({ kind, target: target?.id, note:note.trim() || undefined,
      skill:kind === "attack" || (kind === "run" && f.footwork?.includes(skill)) ? skill : "" });
  const bag = (op: string, name = chosen?.name) => void send({ kind: "bag", ...(arena?{bagOp:op}:{op}), item: name });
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
        <button onClick={() => mute(!sound)}>{sound ? "静音" : "开声"}</button>
        {active&&turn&&f.venue==="spar"&&!f.revision&&f.fighters.length===2&&<button disabled={busy} onClick={()=>void send({kind:"stop"})}>停手</button>}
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
        </aside>
        <main>
          {f.fighters.map((p, i) => {
            const impact = hit?.target === p.name;
            return (
              <button
                className="bf-piece"
                data-slot={slots[i]}
                data-seat={p.id}
                data-aura={p===me && (p.maxQi||0)>40}
                data-acting={p === actor}
                data-focus={p === target}
                data-aim={canHit(p.id)}
                title={canHit(p.id) ? (f.aliases[skill] || skill || "徒手") + " · " + p.name : undefined}
                data-out={p.out || !p.hp}
                key={p.id}
                onClick={() => {
                  if (foes.includes(p)) chooseTarget(p.id);
                  else if (!p.masked) requestCharacterCard(p.name);
                }}
              >
                <span
                  key={impact ? last?.index : 0}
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
                  {impact && !!hit.damage && (
                    <em>
                      {p.name} −{hit.damage}
                    </em>
                  )}
                </span>
                <b>{p.name}</b>
                {!!p.conditions?.length&&p.hp>0&&!p.out&&<span className="bf-conditions"
                  aria-label={p.name+"的状态"} title={p.conditions.map(t=>t.kind+" · 余"+t.remaining+"次行动").join("，")}>
                  {p.conditions.map(t=><span key={t.kind}>{t.kind}{t.remaining}</span>)}
                </span>}
                <i>
                  <u style={{ width: (100 * p.hp) / p.max + "%" }} />
                </i>
                {p===me && <span className="bf-vitals" aria-label="战中气血与内功">
                  血 {p.hp}/{p.max}<span>气 {p.qi??40}/{p.maxQi??40}</span>
                </span>}
              </button>
            );
          })}
          {contact && <ArtImpact key={contact.revision} contact={contact} field={f}/>}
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
                {lines.length>0&&<div className="bf-voices" aria-label="阵前对话" aria-live="polite">
                  {lines.map(line=><p key={line.id} data-self={line.id===me?.id}><b>{line.name}</b>「{line.words}」</p>)}
                </div>}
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
                    />
                    <button
                      disabled={disabled || !alias}
                      onClick={() => void send({ kind: "rename", skill, alias })}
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
                <fieldset disabled={disabled || f.spent.bag}>
                  <button disabled={!chosen} onClick={() => bag("show")}>
                    展示
                  </button>
                  <button disabled={!chosen} onClick={() => bag("eat")}>
                    服用
                  </button>
                  <button disabled={!chosen} onClick={() => bag("eatAll")}>
                    全服
                  </button>
                  <button disabled={!chosen} onClick={() => bag("equip")}>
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
                {[...f.rounds].reverse().map((r) => (
                  <p key={r.index}>
                    {r.narration} {r.events?.join(" ")}
                  </p>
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
            </b>
            {(Object.keys(reactions) as (keyof typeof reactions)[]).map((choice) => (
              <button
                key={choice}
                disabled={busy || (dest === me && choice === "protect") || (choice === "counter" && !!f.footwork?.includes(skill))}
                {...grace(() =>
                  void send({
                    kind: "respond",
                    choice,
                    skill: choice === "counter" || (choice === "run" && f.footwork?.includes(skill)) ? skill : "",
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
