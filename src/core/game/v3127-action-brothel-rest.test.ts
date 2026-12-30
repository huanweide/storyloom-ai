// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ACTION_SLOTS, actionCoverageSummary, resolveActionForButton, resolveActionModelSpec } from "./action-model-registry";
import { REST_ACTIVITIES, executeRestActivity } from "./rest-activities";
import { worldStep, worldView } from "./rain-world";
import { parseExtensions } from "./session-extensions";
import type { RainState } from "./rain-house";

describe("22 动作 3D 即插即用协议", () => {
  it("恰好 22 项（P0=6, P1=6, P2=5, EXT=5）且 manifest.json 完整对齐", () => {
    const sum = actionCoverageSummary();
    expect(sum.total).toBe(22);
    expect(sum.P0).toBe(6);
    expect(sum.P1).toBe(6);
    expect(sum.P2).toBe(5);
    expect(sum.EXT).toBe(5);

    const manifestPath = path.resolve(process.cwd(), "public/dolls/actions/manifest.json");
    if (!fs.existsSync(manifestPath)) {
      for (const def of ACTION_SLOTS) expect(resolveActionModelSpec(def.slot).isCustom).toBe(false);
      return;
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    for (const def of ACTION_SLOTS) {
      expect(manifest.slots[def.slot], `manifest 缺少槽位 ${def.slot}`).toBeTruthy();
    }
  });

  it("乳交/骑乘/口交/拉珠/壁咚/抚琴均精准映射，ready=true 时秒接自定义 GLB", () => {
    expect(resolveActionForButton("titjob")?.slot).toBe("titjob");
    expect(resolveActionForButton("titjob")?.brothelName).toBe("雪拥双峰");
    expect(resolveActionForButton("cowgirl")?.slot).toBe("cowgirl");
    expect(resolveActionForButton("deepthroat")?.slot).toBe("oral_deepthroat");
    expect(resolveActionForButton("bead_push")?.slot).toBe("beads_step");
    expect(resolveActionForButton("wall_press")?.slot).toBe("wall_press");
    expect(resolveActionForButton("show")?.slot).toBe("brothel_qin");

    const fallback = resolveActionModelSpec("titjob");
    expect(fallback.isCustom).toBe(false);

    const ready = resolveActionModelSpec("titjob", {
      version: 1,
      slots: {
        titjob: { ready: true, customModel: "/dolls/actions/titjob.glb", clips: { fast: "tit_fast_v2" } },
      },
    });
    expect(ready.isCustom).toBe(true);
    expect(ready.url).toBe("/dolls/actions/titjob.glb");
    expect(ready.clips.fast).toBe("tit_fast_v2");
  });
});

describe("「榻畔温存」趣味歇息系统与青楼接入", () => {
  it("6 种趣味歇息均能结算，追问隐秘得线索、温汤清痕清不应期、掖被与偷吻区分收益", () => {
    expect(REST_ACTIVITIES).toHaveLength(6);

    const noPartner = executeRestActivity({
      activityId: "pillow_talk",
      actorName: "主角",
      stamina: 40,
      health: 80,
      day: 2,
      round: 3,
    });
    expect(noPartner.ok).toBe(false);

    const probe = executeRestActivity({
      activityId: "pillow_talk",
      choiceId: "probe",
      actorName: "主角",
      partnerName: "白蘅",
      stamina: 40,
      health: 80,
      day: 2,
      round: 3,
      partnerBackground: "暗中在等一封旧信",
    });
    expect(probe.ok).toBe(true);
    expect(probe.intelClue?.claim).toContain("旧信");

    const bath = executeRestActivity({
      activityId: "warm_bath",
      choiceId: "apply_salve",
      actorName: "主角",
      stamina: 30,
      health: 70,
      day: 2,
      round: 3,
    });
    expect(bath.hygieneFull).toBe(true);
    expect(bath.clearMarks).toBe(true);
    expect(bath.resetRefractory).toBe(true);
    expect(bath.healthDelta).toBeGreaterThanOrEqual(14);

    const gentle = executeRestActivity({
      activityId: "tuck_in",
      choiceId: "gentle",
      actorName: "主角",
      partnerName: "柳眠",
      stamina: 40,
      health: 90,
      day: 2,
      round: 3,
    });
    const tease = executeRestActivity({
      activityId: "tuck_in",
      choiceId: "tease",
      actorName: "主角",
      partnerName: "柳眠",
      stamina: 40,
      health: 90,
      day: 2,
      round: 3,
    });
    expect(gentle.trustDelta).toBeGreaterThan(tease.trustDelta);
    expect(tease.desireDelta).toBeGreaterThan(gentle.desireDelta);
  });

  it("worldStep rest_activity 真实恢复体力/清痕/写情报/推进时段，且不破坏原 rest", () => {
    const s: RainState = {
      session: "s-rest",
      round: 4,
      me: "主角",
      ext: parseExtensions({ clock: { day: 2, period: 1 } }),
      sheets: {
        主角: {
          name: "主角",
          stamina: 30,
          trainingState: { stamina: 30, health: 75, hygiene: 40, refractoryRounds: 2, mood: 45 },
          attire: { marks: [{ label: "鞭痕", at: 1 }] },
        },
        白蘅: {
          name: "白蘅",
          role: "花魁",
          background: "听说三层暗格里藏着一卷旧曲谱",
        },
      },
      relations: {},
    };

    const msg = worldStep(s, { op: "rest_activity", id: "pillow_talk", name: "白蘅", choice: "probe" });
    expect(msg).toContain("相拥枕边话");
    expect(s.sheets["主角"].stamina).toBe(65);
    expect(s.ext.worldIntel?.length).toBe(1);
    expect(worldView(s).lastRest?.choiceId).toBe("probe");

    const bathMsg = worldStep(s, { op: "rest_activity", id: "warm_bath", choice: "wipe_back" });
    expect(bathMsg).toContain("温汤泡浴擦身");
    expect(s.sheets["主角"].trainingState.hygiene).toBe(100);
    expect(s.sheets["主角"].trainingState.refractoryRounds).toBe(0);
    expect(s.sheets["主角"].attire.marks).toBeUndefined();
  });
});
