import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { FREE_POSES, FREE_POSE_OPTIONS, FOOT_SHAPES, poseFromState, DOLL_TWEAK_AXES, DOLL_TWEAK_DEFAULT, tweakRotations } from "./doll-poses";
import { garmentTintFromName, pinkLayersFromAttire } from "./pink-layers";

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("自由姿态库 + 穿脱动画 + 效果演示（v3.103.0 → v3.105.0）", () => {
  it("女性 13 套高收益姿态 + 男偶惩罚三件套 + 压制，都有骨骼角与正文 poseTag", () => {
    expect(FREE_POSE_OPTIONS.filter((o) => o.gender === "female")).toHaveLength(13);
    expect(FREE_POSE_OPTIONS.filter((o) => o.gender === "male")).toHaveLength(4);
    for (const id of [
      "sit_side", "kneel_seiza", "foot_present", "lean_wall", "bow_low", "lie_side", "kneel_arch", "foot_play",
      "kneel_forward", "side_legs", "sit_lounge", "stand_arch", "butt_up",
    ]) {
      const def = FREE_POSES[id as keyof typeof FREE_POSES];
      expect(def.label.length).toBeGreaterThan(0);
      expect(def.rots.length).toBeGreaterThan(4);
      expect(def.poseTag.length).toBeGreaterThan(8);
      for (const r of def.rots) {
        expect(["X", "Y", "Z"]).toContain(r.axis);
        expect(Number.isFinite(r.deg)).toBe(true);
        expect(r.bone.startsWith("J_Bip_")).toBe(true);
      }
    }
    for (const id of ["punish_kneel", "punish_bound", "punish_collapsed", "press_down"]) {
      expect(FREE_POSES[id as keyof typeof FREE_POSES].rots.length).toBeGreaterThan(3);
    }
  });

  it("足部形态键叠加：绷足弓/蜷趾/张趾/抬跟/内扣都有 Foot/ToeBase 角", () => {
    expect(Object.keys(FOOT_SHAPES)).toEqual(["arch_high", "toes_curl", "toes_spread", "heel_raise", "inner_roll"]);
    for (const s of Object.values(FOOT_SHAPES)) {
      expect(s.rots.length).toBeGreaterThan(0);
      expect(s.rots.every((r) => /Foot|ToeBase/.test(r.bone))).toBe(true);
    }
  });

  it("姿态微调：7 轴滑杆有定义，零点不着墨，拉到 ±1 有界且方向正确", () => {
    expect(DOLL_TWEAK_AXES.map((a) => a.id)).toEqual(["waist", "chest", "head", "hips", "arms", "legs", "feet"]);
    expect(tweakRotations(DOLL_TWEAK_DEFAULT)).toEqual([]);
    expect(tweakRotations(undefined)).toEqual([]);
    const max = tweakRotations({ waist: 1, chest: 1, head: 1, hips: 1, arms: 1, legs: 1, feet: 99 });
    expect(max.length).toBe(10); // 臂/腿/足各左右两根
    const byBone = new Map(max.map((r) => [`${r.bone}:${r.axis}`, r.deg]));
    expect(byBone.get("J_Bip_C_Spine:X")).toBe(16);
    expect(byBone.get("J_Bip_C_Chest:X")).toBe(14);
    expect(byBone.get("J_Bip_C_Head:X")).toBe(18);
    expect(byBone.get("J_Bip_C_Hips:Z")).toBe(12);
    expect(byBone.get("J_Bip_L_UpperArm:Z")).toBe(26);
    expect(byBone.get("J_Bip_R_UpperArm:Z")).toBe(-26);
    expect(byBone.get("J_Bip_L_UpperLeg:X")).toBe(-22);
    expect(byBone.get("J_Bip_L_Foot:X")).toBe(26); // 被 clamp 到 1，不越界
    // 负数方向相反；非法值当 0
    const neg = tweakRotations({ waist: -1, arms: -1, head: Number.NaN });
    expect(neg.find((r) => r.bone === "J_Bip_C_Spine")?.deg).toBe(-16);
    expect(neg.find((r) => r.bone === "J_Bip_L_UpperArm")?.deg).toBe(-26);
    expect(neg.some((r) => r.bone === "J_Bip_C_Head")).toBe(false);
  });

  it("衣装染色：按衣物名里的颜色词推导（长词优先、无词返回 null）", () => {
    expect(garmentTintFromName("玄青长袍")).toBe("#3a3d47");
    expect(garmentTintFromName("绯红抹胸上衫")).toBe("#c04a52");
    expect(garmentTintFromName("月白罗衫")).toBe("#ece7dd");
    expect(garmentTintFromName("金丝云锦大氅")).toBe("#c9a257");
    expect(garmentTintFromName("破旧麻衣")).toBe("#a08d76");
    expect(garmentTintFromName("劲装长裤")).toBeNull();
    expect(garmentTintFromName("神秘衣裳")).toBeNull();
    expect(garmentTintFromName("")).toBeNull();
    const l = pinkLayersFromAttire({ worn: { outer: { name: "玄青长袍", state: "worn" }, top: { name: "绯红抹胸上衫", state: "worn" }, bottom: { name: "月白束裙", state: "worn" } } });
    expect(l.tints).toEqual({ puffer: "#3a3d47", cardigan: "#c04a52", skirt: "#ece7dd" });
    expect(pinkLayersFromAttire(undefined).tints).toEqual({ puffer: null, cardigan: null, skirt: null });
  });

  it("poseFromState 状态映射：女偶看畏怯/情动/囚禁，男偶看惩罚/失力", () => {
    expect(poseFromState({ gender: "female", punished: true })).toBe("kneel_seiza");
    expect(poseFromState({ gender: "female", desire: 80 })).toBe("foot_present");
    expect(poseFromState({ gender: "female", imprisoned: true })).toBe("sit_side");
    expect(poseFromState({ gender: "female" })).toBe("lean_wall");
    expect(poseFromState({ gender: "male", imprisoned: true, fear: 80 })).toBe("punish_collapsed");
    expect(poseFromState({ gender: "male", imprisoned: true })).toBe("punish_kneel");
  });

  it("Doll3D 接线：穿脱缓动动画 + 染色 + 红臀 + 演示脉冲 + 自由姿态 + 足形态键 + 微调", () => {
    const src = read("src/components/game/saga/Doll3D.tsx");
    expect(src).toContain("const fadeLayers = new Map");
    expect(src).toContain("const updateLayerFade =");
    expect(src).toContain("updateLayerFade(easeDt);");
    expect(src).toContain("const retargetLayer =");
    expect(src).toContain('st.slideFrom = prevTarget < 0.01 ? -0.16 : st.slideCur');
    expect(src).toContain("const dressFx = { start: -99, dir: 0 }");
    expect(src).toContain("dressFx.start = poseTime");
    expect(src).toContain("const paintLayerTint =");
    expect(src).toContain('paintLayerTint("Puffer", next.tints?.puffer)');
    expect(src).toContain("const surface = bindSurface(THREE, root, isPink, !!knitNode)");
    // 落点与回弹由皮肤层计算，动作不能再触发背面视角或计时转回。
    expect(src).toContain("impactDepth(age,tool)");
    expect(src).toContain("spawnStrikeMark(tool,spot,surface.anchor(spot),poseTime,true)");
    expect(src).not.toMatch(/demoYawHold|targetYaw/);
    expect(src.match(/\.setYaw\(/g)).toHaveLength(1);
    expect(src).toMatch(/\.setYaw\(side === "back" \? Math.PI : 0\);\s*\}, \[side,viewKey\]\)/);
    expect(src).toContain('data-demo-pulse={k}');
    expect(src).toContain('prKind === "spank"');
    expect(src).toContain('prKind === "whip"');
    expect(src).toContain('poseRef.current==="prostrate" && freePoseRef.current==="none"');
    expect(src).toContain('? "kneel_forward" : freePoseRef.current');
    expect(src).toContain("const def = FREE_POSES[target]");
    expect(src).toContain("FOOT_SHAPES[footShapeRef.current]");
    expect(src).toContain("tweakRotations(tw)");
    expect(src).toContain("data-free-pose=");
    expect(src).toContain("data-foot-shape=");
    expect(src).toContain("data-tweak=");
  });

  it("Doll3D 手动落手线：射线判位 / 掌印鞭痕留疤 / 红臀累积 / onImpact 回写", () => {
    const src = read("src/components/game/saga/Doll3D.tsx");
    expect(src).toContain("const spawnStrikeMark =");
    expect(src).toContain("const performStrike =");
    expect(src).toContain("const hitFromPointer =");
    expect(src).toContain("const updateStrikeMarks =");
    expect(src).toContain("const syncScars =");
    expect(src).toContain("strikeRay.setFromCamera(strikeNdc, camera)");
    expect(src).toContain("strikeRay.intersectObjects(surface.bodies, false)");
    expect(src).toContain("pulseRef.current = { kind: tool === \"whip\" ? \"whip\" : \"spank\"");
    expect(src).toContain("onImpactRef.current?.(tool, { spot, count: strikeCountLocal, point:");
    expect(src).toContain("surface.impulses[slot].set(point.x,point.y,point.z,impactDepth(age,tool))");
    expect(src).toContain("surface.marks[i].set(point.x,point.y,point.z");
    expect(src).toContain('data-strike-mode="hand"');
    expect(src).toContain('data-strike-mode="whip"');
    expect(src).toContain('data-strike-clear="1"');
    expect(src).toContain("is-striking");
    // 演示/落手同一套脉冲：同类连点也要有新冲量（按 key 判定）
    expect(src).toContain("prKey !== jiggle.prevKey");
    // 穿脱配合动作
    expect(src).toContain("dressEnv");
    // 手动落痕不随刷新丢：从人物卡痕迹还原淡疤
    expect(src).toContain("apiRef.current?.syncScars(");
  });

  it("衣柜接线：一键全脱 / 一键重穿 + 持痕淡去 + 落手回写痕记", () => {
    const panel = read("src/components/game/saga/AttirePanel.tsx");
    expect(panel).toContain("async function quickStrip(all: boolean)");
    expect(panel).toContain('data-quick-strip="1"');
    expect(panel).toContain('data-quick-dress="1"');
    expect(panel).toContain("toggleDollMode(true)");
    expect(panel).toContain("const handleDollImpact = useCallback(");
    expect(read("src/components/game/saga/use-doll-marks.ts")).toContain('action: "mark"');
    expect(panel).toContain("onImpact={handleDollImpact}");
    const route = read("src/app/api/game/world/attire/route.ts");
    expect(route).toContain('if (action === "mark")');
    expect(route).toContain("ATTIRE_MARK_MAX");
  });

  it("自定义拍打部位 + 撅臀 + 音效同步（v3.107.0）", () => {
    expect(FREE_POSES.butt_up.label).toContain("撅臀");
    expect(FREE_POSES.butt_up.rots.length).toBeGreaterThan(8);
    expect(FREE_POSES.butt_up.poseTag).toContain("臀");
    const src = read("src/components/game/saga/Doll3D.tsx");
    expect(src).toContain("surface.anchor(locked)");
    expect(src).toContain("surfaceSpot(point)");
    expect(src).not.toContain("g.position.z += frontSide");
    expect(src).toContain("const locked = strikeSpotRef.current;");
    expect(src).toContain("data-strike-spot={o.id}");
    expect(src).toContain("buttKickX");
    expect(src).toContain("clampZ");
    expect(src).toContain("playSlap(tool, { strength });");
    expect(src).toContain('playVoice(gender === "female" ? "female" : "male", mood);');
    expect(src).toContain('data-sfx-toggle="1"');
    expect(src).toContain('data-sfx-demo="female"');
    expect(src).toContain('data-sfx-demo="male"');
    expect(src).toContain("playStrikeSfx(");
    const sfx = read("src/core/game/doll-sfx.ts");
    expect(sfx).toContain("export function playSlap(");
    expect(sfx).toContain("export function playVoice(");
    expect(sfx).toContain("export async function renderSfxOffline(");
    const voices = read("src/core/game/doll-voice.ts");
    for (const g of ["female", "male"]) expect(voices).toContain(`${g}: {`);
    for (const m of ["soft", "gasp", "moan", "sigh", "climax"]) expect(voices).toContain(`${m}: {`);
    expect(sfx).toContain("playStrikeSfx");
    expect(sfx).toContain("/audio/sfx/wardrobe/");
    expect(sfx).not.toContain("createOscillator(");
  });
});

