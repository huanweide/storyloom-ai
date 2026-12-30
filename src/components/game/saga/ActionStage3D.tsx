"use client";
/**
 * ActionStage3D —— 电影级「听雨演出视窗」& 真 GLB 即插即用播放器
 *
 * 原则：
 *   - 仅当 /dolls/actions/manifest.json 中对应槽位 ready === true 时，才动态启动 Three.js 加载真实 GLB；
 *   - 默认态（3D 视作外部已完成待放入）绝不渲染 T-Pose 假小人，改为高颜值古风动态演出视窗：
 *     高清实景底图 × 阶层光影滤镜 × 呼吸暖晕 × 宋楷朱金题名卡 × 五柱三段动态节拍光波条 × 机位/暂停/换皮控坞。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ACTION_PHASE_LABEL,
  ACTION_TIER_META,
  getActionSlot,
  resolveActionModelSpec,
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

const CAMERA_LABEL: Record<StageCameraAngle, string> = {
  front: "正面",
  side: "侧面",
  closeup: "特写",
  back: "背面",
};

type Props = {
  actionSlot: ActionSlotKey;
  phase?: ActionPhase;
  skinId?: RoomSkinPresetId;
  stageHeight?: number;
  compact?: boolean;
  showSkinPicker?: boolean;
  actorNames?: string;
  mirrorPair?: MirrorPair;
  duetPair?: Omit<DuetStageProps, "slot" | "skinId" | "phase">;
  onPhaseChange?: (phase: ActionPhase) => void;
  onSkinChange?: (skinId: RoomSkinPresetId) => void;
};

function canUseWebGL(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (/jsdom/i.test(window.navigator?.userAgent || "")) return false;
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export function ActionStage3D({
  actionSlot,
  phase: phaseProp,
  skinId,
  stageHeight,
  compact = false,
  showSkinPicker = false,
  actorNames,
  mirrorPair,
  duetPair,
  onPhaseChange,
  onSkinChange,
}: Props) {
  const [localPhase, setLocalPhase] = useState<ActionPhase>(phaseProp ?? "slow");
  const [localSkinId, setLocalSkinId] = useState<RoomSkinPresetId>(getActionSlot(actionSlot).defaultSkinId);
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
  const activeSkinId = skinId ?? localSkinId;
  const spec = useMemo(() => resolveActionModelSpec(actionSlot, manifest), [actionSlot, manifest]);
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
    if (!skinId) setLocalSkinId(def.defaultSkinId);
  }, [skinId, def.defaultSkinId]);

  useEffect(() => {
    let alive = true;
    if (typeof fetch !== "function") return;
    fetch("/dolls/actions/manifest.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (alive && data && typeof data === "object") setManifest(data as ActionModelManifest);
      })
      .catch(() => {
        if (alive) setManifest({ version: 1, slots: {} });
      });
    return () => {
      alive = false;
    };
  }, []);

  // 仅当同事把真实 GLB 放入并设 ready: true 时才启动 Three.js 播放器（零 T-Pose 假人）
  useEffect(() => {
    if (!spec.isCustom || !spec.url || !canUseWebGL()) {
      setGlbReady(false);
      return;
    }
    const host = mountRef.current;
    if (!host) return;
    let disposed = false;
    let raf = 0;
    let cleanup = () => {};

    (async () => {
      try {
        const [THREE, { GLTFLoader }] = await Promise.all([
          import("three"),
          import("three/examples/jsm/loaders/GLTFLoader.js"),
        ]);
        if (disposed || !mountRef.current) return;

        const w = Math.max(280, host.clientWidth || 640);
        const h = Math.max(180, host.clientHeight || stageHeight || 340);
        const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.2;
        host.replaceChildren(renderer.domElement);

        const world = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 40);
        const lt = skin.lighting;
        world.add(new THREE.HemisphereLight(lt.hemiSky, lt.hemiGround, lt.hemiIntensity));
        const keyLight = new THREE.DirectionalLight(lt.keyColor, lt.keyIntensity);
        keyLight.position.set(-2.2, 3.0, 2.0);
        world.add(keyLight);

        const posMap: Record<StageCameraAngle, [number, number, number]> = {
          front: [0, 1.35, 2.9],
          side: [2.7, 1.35, 0.4],
          closeup: [0.4, 1.25, 1.65],
          back: [0, 1.4, -2.8],
        };
        camera.position.set(...posMap[cameraAngle]);
        camera.lookAt(0, 0.8, 0);

        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(spec.url);
        if (disposed) return;
        const root = gltf.scene;
        if (def.originAnchor === "bed_y0") root.position.y += 0.44;
        world.add(root);

        let mixer: import("three").AnimationMixer | null = null;
        if (gltf.animations.length > 0) {
          mixer = new THREE.AnimationMixer(root);
          const clipName = spec.clips[phase];
          const clip = gltf.animations.find((c) => c.name === clipName) || gltf.animations[0];
          mixer.clipAction(clip).play();
        }
        setGlbReady(true);

        let lastTime = performance.now();
        const loop = () => {
          if (disposed) return;
          raf = requestAnimationFrame(loop);
          const now = performance.now();
          const dt = Math.min(0.05, (now - lastTime) / 1000);
          lastTime = now;
          if (mixer && !paused) mixer.update(dt);
          renderer.render(world, camera);
        };
        loop();

        cleanup = () => {
          disposed = true;
          cancelAnimationFrame(raf);
          renderer.dispose();
          if (host.contains(renderer.domElement)) host.removeChild(renderer.domElement);
        };
      } catch {
        if (!disposed) setGlbReady(false);
      }
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      cleanup();
    };
  }, [spec, def.originAnchor, skin.lighting, phase, cameraAngle, paused, stageHeight]);

  const setPhase = (next: ActionPhase) => {
    setLocalPhase(next);
    onPhaseChange?.(next);
  };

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
            {def.tier}
          </span>
          <strong>{def.brothelName}</strong>
          <small>
            {def.label} · {def.participants === 2 ? "双人戏" : "单人戏"}
            {actorNames ? ` · ${actorNames}` : ""}
          </small>
        </div>
        <div className="as3-controls">
          {duetPair && <DuetStage {...duetPair} slot={actionSlot} skinId={activeSkinId} phase={phase} />}
          {mirrorPair && <MirrorScene {...mirrorPair} skinId={activeSkinId} />}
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
                setLocalSkinId(next);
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

        {/* 真 GLB 播放器容器（仅 ready=true 时启用，零假人） */}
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

            <p className="as3-line">{def.phaseText[phase]}</p>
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
          <span className="as3-track-pill">3D 动作已载入 · {def.label}</span>
        )}
      </div>

      <footer className="as3-foot">
        <span className="as3-foot-desc">{def.desc}</span>
        <span className="as3-foot-meta">
          {duetInfo
            ? `${duetInfo.exact ? "双人演出" : "对应镜头"} · ${duetLabel}`
            : mirrorPair
              ? "可开启镜室 · 双人夜话"
              : `${def.participants === 2 ? "双人场景" : "单人场景"} · ${ACTION_PHASE_LABEL[phase]}`}
        </span>
      </footer>
    </section>
  );
}
