"use client";
import {tintedCast,useRoster3D} from "./YunxiCast";
import {canParticipate} from "@/core/game/participant-policy";
import {stageAvailable} from "@/core/game/duet-stage";
import {sexOf,type Sheet3D} from "@/core/game/yunxi";
import type {DollAttireLike} from "@/core/game/pink-layers";
import type {Performer} from "./stage-rig";
import {mountPerformance,type Projection} from "./action-projector";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ACTION_PHASE_LABEL,
  ACTION_TIER_META,
  getActionSlot,
  actionProjection,
  type ActionModelManifest,
  type ActionPhase,
  type ActionSlotKey,
} from "@/core/game/action-model-registry";
import {
  ROOM_SKIN_PRESETS,
  resolveRoomSkin,
  type RoomSkinPresetId,
} from "@/core/game/room-skin-kit";
import { MirrorScene, type MirrorPair } from "./MirrorScene";
import { DuetStage, type DuetStageProps } from "./DuetStage";
import { resolveDuetShotInfo } from "@/core/game/duet-stage";
import "./ActionStage3D.css";

export type StageCameraAngle = "front" | "side" | "closeup" | "back";

const defaultAction:Partial<Record<ActionSlotKey,string>>={self_masturbation:"女式",hand_foot_edge:"足交",oral_deepthroat:"口交",doggy_rear:"后入",cunnilingus_rimming:"舔阴"};
const branchLabel:Record<string,string>={male_solo:"男式",handjob:"手交",deepthroat:"深喉",anal:"肛交",rimming:"舔肛"};
const CAMERA_LABEL: Record<StageCameraAngle, string> = {
  front: "正面",
  side: "侧面",
  closeup: "特写",
  back: "背面",
};

export type StageRole={name:string;gender?:string;age?:number|string|null;attire?:DollAttireLike;hair?:string;minor?:boolean;isMinor?:boolean};
type Props = {
  roles?:StageRole[];
  allowImprisoned?:boolean;
  actionSlot: ActionSlotKey;
  phase?: ActionPhase;
  skinId?: RoomSkinPresetId;
  stageHeight?: number;
  compact?: boolean;
  showSkinPicker?: boolean;
  actorNames?: string;
  move?: string;
  soloGender?: "female"|"male";
  playable?: boolean;
  mirrorPair?: MirrorPair;
  duetPair?: Omit<DuetStageProps, "slot" | "skinId" | "phase">;
  onPhaseChange?: (phase: ActionPhase) => void;
  onSkinChange?: (skinId: RoomSkinPresetId) => void;
};

export function ActionStage3D({
  actionSlot,
  phase: phaseProp,
  skinId,
  stageHeight,
  compact = false,
  showSkinPicker = false,
  actorNames,
  roles,
  allowImprisoned=false,
  move,
  soloGender,
  playable=true,
  mirrorPair,
  duetPair,
  onPhaseChange,
  onSkinChange,
}: Props) {
  const roster=useRoster3D();
  const castKey=JSON.stringify(roles?.slice(0,getActionSlot(actionSlot).participants).map(role=>{
    const name=role.name||roster.player;
    const sheet=roster.sheets[name];
    const actor:Sheet3D={...sheet,name,gender:role.gender||sheet?.gender,age:sheet?.age??role.age,
      rainHair:sheet?.rainHair??role.hair,
      minor:role.minor||sheet?.minor,isMinor:role.isMinor||sheet?.isMinor};
    const gender=sexOf(actor);
    if(!name||!gender||!canParticipate(actor,{strictAgeFormat:true,allowImprisoned})||!stageAvailable(actor))return null;
    if(roster.key&&!roster.player&&!sheet)return null;
    const attire=role.attire??sheet?.attire;
    return {name,cast:tintedCast(roster.key,name,gender,actor),
      attire:attire&&{worn:attire.worn,off:(attire as DollAttireLike).off,sockLayers:attire.sockLayers}};
  }));
  const performers=useMemo<Performer[]|undefined>(()=>castKey?JSON.parse(castKey):undefined,[castKey]);
  const [localPhase, setLocalPhase] = useState<ActionPhase>(phaseProp ?? "slow");
  const [room, setRoom] = useState<{slot:ActionSlotKey; id:RoomSkinPresetId}>();
  const [cameraAngle, setCameraAngle] = useState<StageCameraAngle>("front");
  const [paused, setPaused] = useState(false);
  const [manifest, setManifest] = useState<ActionModelManifest | null>(null);
  const [glbReady, setGlbReady] = useState(false);
  const mountRef = useRef<HTMLDivElement | null>(null);

  // 正式面板给出初始节拍，只有同时传回调的宿主才持续控制节拍。
  const phase = onPhaseChange ? phaseProp ?? localPhase : localPhase;
  useEffect(()=>{
    if(phaseProp)setLocalPhase(phaseProp);
  },[phaseProp,actionSlot,actorNames]);
  const activeSkinId = skinId ?? (room?.slot===actionSlot ? room.id : getActionSlot(actionSlot).defaultSkinId);
  const [selection,select]=useState<{slot:string;move:string}|null>(null);
  const requested=actionSlot==="self_masturbation"&&soloGender==="male"
    ? "male_solo" : move||duetPair?.action||"";
  const variant=selection?.slot===actionSlot?selection.move:requested;
  useEffect(()=>{select(null)},[requested,actionSlot,actorNames]);
  const spec = useMemo(()=>actionProjection(actionSlot,manifest,variant),[actionSlot,manifest,variant]);
  const choices=manifest?.slots?.[actionSlot]?.variants;
  const [failure,fail]=useState(false);
  const [attempt,retry]=useState(0);
  const engine=useRef<Projection|null>(null);
  const def = spec.def;
  const skin = useMemo(
    () => resolveRoomSkin(activeSkinId, undefined, "room_bed"),
    [activeSkinId],
  );
  const tierMeta = ACTION_TIER_META[def.tier];
  const duetInfo = useMemo(
    () =>
      duetPair
        ? resolveDuetShotInfo({
            action: duetPair.action,
            slot: actionSlot,
            initial: duetPair.initial,
          })
        : null,
    [duetPair, actionSlot],
  );
  const duetLabel = duetInfo
    ? `${String(duetInfo.no).padStart(2, "0")} ${duetInfo.title}`
    : "";

  useEffect(() => {
    let alive = true;
    if (typeof fetch !== "function") return;
    fetch("/dolls/actions/manifest.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (alive) setManifest(data?.slots ? data : {version:1,slots:{}});
      })
      .catch(() => {
        if (alive) setManifest({ version: 1, slots: {} });
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(()=>{
    const host=mountRef.current;
    setGlbReady(false);
    if(performers?.some(person=>!person))return;
    fail(false);
    if(!host||!spec.isCustom||!playable||!spec.url||/jsdom/i.test(navigator.userAgent))return;
    const player=mountPerformance(host,spec,skin.lighting,skin.fabric,()=>setGlbReady(true),()=>fail(true),performers);
    engine.current=player;
    return ()=>{engine.current=null;player.dispose()};
  },[spec,skin.lighting,skin.fabric,playable,attempt,performers]);
  useEffect(()=>{
    engine.current?.change(phase,cameraAngle,paused);
  },[phase,cameraAngle,paused,spec,skin.lighting,skin.fabric,playable,attempt,performers]);

  const setPhase = (next: ActionPhase) => {
    setLocalPhase(next);
    onPhaseChange?.(next);
  };

  if(roles && manifest && !spec.isCustom && !duetPair && !mirrorPair){
    return <section className="as3-shell" data-action-slot={def.slot} aria-label={def.label}>
      <div className="as3-head"><strong>{actorNames}</strong><span>{def.brothelName}</span></div>
      <div className="as3-viewport" style={{height:"min(36vh, 320px)"}}>
        <img className="as3-scene-img" src={skin.backdrop.url} alt={skin.name}/>
      </div>
    </section>;
  }

  return (
    <section
      className={`as3-shell${compact ? " as3-compact" : ""}${paused ? " as3-paused" : ""}`}
      data-action-slot={def.slot}
      data-action-phase={phase}
      data-camera={cameraAngle}
      style={{
        borderColor: `${skin.moodFilter.borderAccent}7a`,
        borderLeftColor: skin.moodFilter.borderAccent,
        backgroundColor: skin.moodFilter.panelBg,
        ...(stageHeight ? ({ "--as3-height": `${stageHeight}px` } as React.CSSProperties) : null),
      }}
      aria-label={`${def.label} 演出视窗`}
    >
      <header className="as3-head">
        <div className="as3-title-wrap">
          <span className="as3-tier" style={{ borderColor: `${tierMeta.accent}99`, color: tierMeta.accent }}>
            预演
          </span>
          <strong>{def.brothelName}</strong>
          <small>
            {branchLabel[variant]??defaultAction[def.slot]??def.label} · {def.participants === 2 ? "双人戏" : "单人戏"}
            {actorNames ? ` · ${actorNames}` : ""}
          </small>
        </div>
        <div className="as3-controls">
          {duetPair && <DuetStage {...duetPair} action={variant||undefined} slot={actionSlot} skinId={activeSkinId} phase={phase} />}
          {mirrorPair && <MirrorScene {...mirrorPair} skinId={activeSkinId} />}
          {!roles&&choices&&<select aria-label="动作分支" className="as3-select" value={Object.hasOwn(choices,variant)?variant:""}
            onChange={e=>select({slot:actionSlot,move:e.target.value})}>
            <option value="">{defaultAction[actionSlot]??def.label}</option>
            {Object.keys(choices).map(k=><option key={k} value={k}>{branchLabel[k]??k}</option>)}
          </select>}
          <div className="as3-seg" role="group" aria-label="节拍切换">
            {(["slow", "fast", "climax"] as ActionPhase[]).map((p) => (
              <button
                key={p}
                type="button"
                className="as3-seg-btn"
                aria-pressed={phase === p}
                data-phase-btn={p}
                onClick={() => setPhase(p)}
              >
                {ACTION_PHASE_LABEL[p]}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="as3-ghost-btn"
            aria-pressed={paused}
            onClick={() => setPaused((v) => !v)}
          >
            {paused ? "继续" : "暂停"}
          </button>
          {showSkinPicker && (
            <select
              className="as3-select"
              aria-label="切换房间皮肤"
              value={activeSkinId}
              onChange={(e) => {
                const next = e.target.value as RoomSkinPresetId;
                setRoom({slot:actionSlot,id:next});
                onSkinChange?.(next);
              }}
            >
              {ROOM_SKIN_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.tierLabel} · {p.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>

      <div className="as3-viewport" data-glb-ready={glbReady ? "1" : "0"}>
        <img
          className={`as3-scene-img as3-cam-${cameraAngle}`}
          src={skin.backdrop.url}
          alt=""
          aria-hidden="true"
          style={{ filter: skin.moodFilter.cssFilter }}
        />
        <div className="as3-tint" style={{ background: skin.moodFilter.tintGradient }} aria-hidden="true" />
        <div className="as3-vignette" style={{ background: skin.moodFilter.vignetteCss }} aria-hidden="true" />
        <div className="as3-lantern-glow" style={{ background: skin.moodFilter.glowCss }} aria-hidden="true" />

        {failure&&<button type="button" className="as3-ghost-btn" style={{position:'absolute',bottom:8,right:8,zIndex:5}} onClick={()=>retry(n=>n+1)}>重新载入</button>}
        <div ref={mountRef} className="as3-canvas-host" />

        {/* 电影级古风演出题名画框 */}
        {!glbReady && (
          <div className="as3-center-card">
            <div className="as3-ornament-line" aria-hidden="true">
              <span />
              <i />
              <span />
            </div>
            <p className="as3-eyebrow">
              {skin.tierLabel} · {skin.name} · {CAMERA_LABEL[cameraAngle]}镜位
            </p>
            <h2 className="as3-calligraphy">{def.brothelName}</h2>
            <p className="as3-sub">{def.label} — {ACTION_PHASE_LABEL[phase]}</p>

            {/* 三段动态节拍光波 */}
            <div className={`as3-wave as3-wave-${phase}`} aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>

            {!roles&&<p className="as3-line">{def.phaseText[phase]}</p>}
          </div>
        )}

        {/* 左上角镜头机位切换条 */}
        <div className="as3-cam-dock" role="group" aria-label="镜头机位">
          {(["front", "side", "closeup", "back"] as StageCameraAngle[]).map((ang) => (
            <button
              key={ang}
              type="button"
              aria-pressed={cameraAngle === ang}
              data-cam-btn={ang}
              onClick={() => setCameraAngle(ang)}
            >
              {CAMERA_LABEL[ang]}
            </button>
          ))}
        </div>

        {glbReady && (
          <span className="as3-track-pill">{def.brothelName} · {ACTION_PHASE_LABEL[phase]}</span>
        )}
      </div>

      <footer className="as3-foot">
        {!roles&&<span className="as3-foot-desc">{def.desc}</span>}
        <span className="as3-foot-meta">
          {glbReady ? `${def.participants===2?"双人":"单人"} · ${ACTION_PHASE_LABEL[phase]}` : duetInfo?.exact
            ? `双人演出 · ${duetLabel}`
            : mirrorPair
              ? "可开启镜室 · 双人夜话"
              : `${def.participants === 2 ? "双人场景" : "单人场景"} · ${ACTION_PHASE_LABEL[phase]}`}
        </span>
      </footer>
    </section>
  );
}
