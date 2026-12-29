"use client";
/**
 * /sleep-studio —— 夜间房间 3D 换皮工坊（9 套阶层预设 × 组件大全 X×N 实时预览）
 */
import { useMemo, useState } from "react";
import { SleepRoomStage } from "@/components/game/saga/SleepRoomStage";
import {
  BED_STYLES,
  CURTAIN_STYLES,
  FABRIC_PALETTES,
  GUARD_CHAIR_STYLES,
  LIGHTING_PRESETS,
  MOOD_FILTERS,
  PROP_SETS,
  ROOM_BACKDROPS,
  TIER_META,
  WOOD_PALETTES,
  computeSkinCombinationCount,
  listPresetsByTier,
  pickRandomOverrides,
  resolveRoomSkin,
  type RoomSkinOverrides,
  type RoomSkinPresetId,
  type RoomTier,
} from "@/core/game/room-skin-kit";
import type { SleepActorSlot, SleepSceneView } from "@/core/game/sleep-scene";
import "./sleep-studio.css";

type DemoMode = "female_bed" | "male_bed" | "double_bed" | "door_guard" | "awake_alert";

const DEMO_MODES: Array<{ id: DemoMode; label: string }> = [
  { id: "female_bed", label: "女卧榻" },
  { id: "male_bed", label: "男卧榻" },
  { id: "double_bed", label: "双人同榻" },
  { id: "door_guard", label: "外门守卫椅打盹" },
  { id: "awake_alert", label: "惊醒态" },
];

function buildDemoScene(mode: DemoMode, presetId: RoomSkinPresetId, skinName: string, backdropUrl: string): SleepSceneView {
  const female: SleepActorSlot = {
    name: "苏晚晴",
    gender: "female",
    age: 24,
    role: "寝殿主母",
    pose: "bed_sleep",
    modelSlot: "bed_female",
    sleepDepth: mode === "awake_alert" ? "awake" : "deep",
    awake: mode === "awake_alert",
  };
  const male: SleepActorSlot = {
    name: "陆沉舟",
    gender: "male",
    age: 28,
    role: "府中公子",
    pose: "bed_sleep",
    modelSlot: "bed_male",
    sleepDepth: mode === "awake_alert" ? "awake" : "deep",
    awake: mode === "awake_alert",
  };
  const guard: SleepActorSlot = {
    name: "石蛋儿",
    gender: "male",
    age: 21,
    role: "外门值守",
    pose: "chair_sleep",
    modelSlot: "guard_chair",
    sleepDepth: "light",
    awake: false,
  };

  if (mode === "door_guard") {
    return {
      active: true,
      mode: "door_guard",
      skinId: presetId,
      backdrop: backdropUrl,
      roomTitle: skinName,
      atmosphere: "檐下灯火微摇，石蛋儿倚在值守椅上垂首打盹，腰间钥匙串在膝侧轻晃。",
      capacity: 1,
      actors: [guard],
      guardDozeBonus: 1,
      canStealGuardKey: true,
    };
  }

  const actors = mode === "female_bed" ? [female] : mode === "male_bed" ? [male] : [female, male];
  return {
    active: true,
    mode: "room_bed",
    skinId: presetId,
    backdrop: backdropUrl,
    roomTitle: skinName,
    atmosphere:
      mode === "awake_alert"
        ? `烛影晃动，${actors.map((a) => a.name).join("与")}已察觉动静坐起身来警惕四周。`
        : `夜深人静，${actors.map((a) => a.name).join("与")}正安然卧榻沉睡（双席兼容新 3D 睡眠模型）。`,
    capacity: 2,
    actors,
    guardDozeBonus: 0,
    canStealGuardKey: false,
  };
}

export default function SleepStudioPage() {
  const [presetId, setPresetId] = useState<RoomSkinPresetId>("palace_vermilion");
  const [overrides, setOverrides] = useState<RoomSkinOverrides>({});
  const [demoMode, setDemoMode] = useState<DemoMode>("female_bed");
  const [copied, setCopied] = useState(false);

  const presetsByTier = useMemo(() => listPresetsByTier(), []);
  const counts = useMemo(() => computeSkinCombinationCount(), []);
  const stageMode = demoMode === "door_guard" ? "door_guard" : "room_bed";
  const resolved = useMemo(() => resolveRoomSkin(presetId, overrides, stageMode), [presetId, overrides, stageMode]);
  const demoScene = useMemo(
    () => buildDemoScene(demoMode, presetId, resolved.name, resolved.backdrop.url),
    [demoMode, presetId, resolved.name, resolved.backdrop.url],
  );

  const overrideKeys = Object.keys(overrides) as Array<keyof RoomSkinOverrides>;

  const setPart = <K extends keyof RoomSkinOverrides>(key: K, val: RoomSkinOverrides[K]) => {
    setOverrides((prev) => ({ ...prev, [key]: val }));
  };

  const jsonPayload = useMemo(
    () =>
      JSON.stringify(
        {
          presetId,
          tier: resolved.tier,
          name: resolved.name,
          mode: stageMode,
          overrides,
          resolvedIds: {
            backdrop: resolved.backdrop.id,
            moodFilter: resolved.moodFilter.id,
            bedStyle: resolved.bedStyle.id,
            curtainStyle: resolved.curtainStyle.id,
            wood: resolved.wood.id,
            fabric: resolved.fabric.id,
            propSet: resolved.propSet.id,
            lighting: resolved.lighting.id,
            guardChair: resolved.guardChair.id,
          },
        },
        null,
        2,
      ),
    [presetId, resolved, stageMode, overrides],
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(jsonPayload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <main className="ss-page">
      <header className="ss-topbar">
        <div>
          <h1>夜宿房间 3D 换皮工坊</h1>
          <p>
            宫中 3 套 · 一般 3 套 · 富有 3 套 ＋ 模块化换皮组件大全（底图 × 滤镜 ＝{" "}
            <b>{counts.backdropXFilter}</b> 种基础光影，总计{" "}
            <b>{counts.grandTotal.toLocaleString("zh-CN")}</b> 种可复用组合）
          </p>
        </div>
        <div className="ss-top-actions">
          <button type="button" onClick={() => setOverrides(pickRandomOverrides())}>
            随机混搭
          </button>
          <button type="button" onClick={() => setOverrides({})} disabled={overrideKeys.length === 0}>
            重置为预设{overrideKeys.length > 0 ? `（已改 ${overrideKeys.length} 项）` : ""}
          </button>
          <button type="button" className="ss-primary-btn" onClick={handleCopy}>
            {copied ? "已复制配置 JSON" : "复制 JSON 配置"}
          </button>
        </div>
      </header>

      <section className="ss-presets-grid" aria-label="三大阶层九套预设">
        {(["palace", "common", "wealthy"] as RoomTier[]).map((tier) => (
          <div key={tier} className={`ss-tier-col ss-tier-${tier}`}>
            <div className="ss-tier-head">
              <strong style={{ color: TIER_META[tier].accent }}>{TIER_META[tier].label}（3 套）</strong>
              <small>{TIER_META[tier].desc}</small>
            </div>
            <div className="ss-preset-list">
              {presetsByTier[tier].map((p) => {
                const preview = resolveRoomSkin(p.id, undefined, "room_bed");
                const active = presetId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`ss-preset-card${active ? " active" : ""}`}
                    data-preset={p.id}
                    onClick={() => {
                      setPresetId(p.id);
                      setOverrides({});
                    }}
                  >
                    <span className="ss-thumb">
                      <img src={preview.backdrop.url} alt="" style={{ filter: preview.moodFilter.cssFilter }} />
                      <i style={{ background: preview.moodFilter.tintGradient }} />
                    </span>
                    <span className="ss-card-text">
                      <b>{p.name}</b>
                      <small>{p.subtitle}</small>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <section className="ss-workspace">
        <div className="ss-stage-col">
          <div className="ss-mode-bar" role="tablist" aria-label="演示场景">
            {DEMO_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={demoMode === m.id}
                data-mode={m.id}
                onClick={() => setDemoMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <SleepRoomStage
            scene={demoScene}
            skinId={presetId}
            skinOverrides={overrides}
            showSkinSwitcher={false}
            stageHeight={430}
          />

          <div className="ss-formula-card">
            <strong>当前配方：</strong>
            <span>
              {resolved.tierLabel} · {resolved.name} ＝ {resolved.backdrop.label} × {resolved.moodFilter.label} ×{" "}
              {stageMode === "door_guard" ? resolved.guardChair.label : `${resolved.bedStyle.label} × ${resolved.curtainStyle.label}`} ×{" "}
              {resolved.wood.label} × {resolved.fabric.label} × {resolved.propSet.label} × {resolved.lighting.label}
            </span>
          </div>
        </div>

        <aside className="ss-kit-col" aria-label="换皮组件大全">
          <div className="ss-kit-group">
            <h3>
              1. 背景底图（{ROOM_BACKDROPS.length} 张复用）
              {overrides.backdrop && <em>已自定义</em>}
            </h3>
            <div className="ss-chip-grid">
              {ROOM_BACKDROPS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  aria-pressed={resolved.backdrop.id === b.id}
                  data-override-backdrop={b.id}
                  onClick={() => setPart("backdrop", b.id)}
                >
                  {b.label}
                  <small>{b.category === "indoor" ? "内" : "外"}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="ss-kit-group">
            <h3>
              2. 氛围滤镜（{MOOD_FILTERS.length} 种光影）
              {overrides.moodFilter && <em>已自定义</em>}
            </h3>
            <div className="ss-chip-grid">
              {MOOD_FILTERS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={resolved.moodFilter.id === m.id}
                  data-override-filter={m.id}
                  onClick={() => setPart("moodFilter", m.id)}
                >
                  <i className="ss-swatch" style={{ background: m.swatch }} />
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ss-kit-group">
            <h3>
              3. 3D 床型（{BED_STYLES.length} 款 · 床面统一 y=0.44）
              {overrides.bedStyle && <em>已自定义</em>}
            </h3>
            <div className="ss-chip-grid">
              {BED_STYLES.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  aria-pressed={resolved.bedStyle.id === b.id}
                  data-override-bed={b.id}
                  onClick={() => setPart("bedStyle", b.id)}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ss-kit-group">
            <h3>
              4. 3D 帷幔（{CURTAIN_STYLES.length} 款）
              {overrides.curtainStyle && <em>已自定义</em>}
            </h3>
            <div className="ss-chip-grid">
              {CURTAIN_STYLES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={resolved.curtainStyle.id === c.id}
                  data-override-curtain={c.id}
                  onClick={() => setPart("curtainStyle", c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ss-kit-group">
            <h3>
              5. 木质色板（{WOOD_PALETTES.length} 套）
              {overrides.wood && <em>已自定义</em>}
            </h3>
            <div className="ss-chip-grid">
              {WOOD_PALETTES.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  aria-pressed={resolved.wood.id === w.id}
                  data-override-wood={w.id}
                  onClick={() => setPart("wood", w.id)}
                >
                  <i className="ss-swatch" style={{ background: w.swatch }} />
                  {w.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ss-kit-group">
            <h3>
              6. 被褥织物（{FABRIC_PALETTES.length} 套）
              {overrides.fabric && <em>已自定义</em>}
            </h3>
            <div className="ss-chip-grid">
              {FABRIC_PALETTES.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={resolved.fabric.id === f.id}
                  data-override-fabric={f.id}
                  onClick={() => setPart("fabric", f.id)}
                >
                  <i className="ss-swatch" style={{ background: f.swatch }} />
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ss-kit-group">
            <h3>
              7. 室内 3D 配饰（{PROP_SETS.length} 套）
              {overrides.propSet && <em>已自定义</em>}
            </h3>
            <div className="ss-chip-grid">
              {PROP_SETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={resolved.propSet.id === p.id}
                  data-override-prop={p.id}
                  onClick={() => setPart("propSet", p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ss-kit-group">
            <h3>
              8. 灯光与漂浮微粒（{LIGHTING_PRESETS.length} 套）
              {overrides.lighting && <em>已自定义</em>}
            </h3>
            <div className="ss-chip-grid">
              {LIGHTING_PRESETS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={resolved.lighting.id === l.id}
                  data-override-light={l.id}
                  onClick={() => setPart("lighting", l.id)}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ss-kit-group">
            <h3>
              9. 外门守卫椅（{GUARD_CHAIR_STYLES.length} 款）
              {overrides.guardChair && <em>已自定义</em>}
            </h3>
            <div className="ss-chip-grid">
              {GUARD_CHAIR_STYLES.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={resolved.guardChair.id === g.id}
                  data-override-guard={g.id}
                  onClick={() => setPart("guardChair", g.id)}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>

          <details className="ss-json-box">
            <summary>查看当前换皮 JSON 配方</summary>
            <pre>{jsonPayload}</pre>
          </details>
        </aside>
      </section>
    </main>
  );
}
