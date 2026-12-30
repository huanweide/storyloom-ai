import { describe, it, expect } from "vitest";
import {
  buildNpcSchedulePrompt,
  isActionLockedBySchedule,
  queryNpcDetachState,
  resolveSceneSchedule,
} from "./npc-schedule";
import { fixedEventsAt, isFixedEventActive, nextFixedEventClock } from "./world-clock";

describe("六段时钟固定事件档位", () => {
  it("每日固定上午档(period=1)开庭，其余时段不处于开庭档", () => {
    expect(isFixedEventActive("court_session", { day: 1, period: 1 })).toBe(true);
    expect(isFixedEventActive("court_session", { day: 2, period: 1 })).toBe(true);
    expect(isFixedEventActive("court_session", { day: 1, period: 0 })).toBe(false);
    expect(isFixedEventActive("court_session", { day: 1, period: 2 })).toBe(false);
    expect(fixedEventsAt({ day: 1, period: 1 }).map((e) => e.id)).toContain("court_session");
  });

  it("错过上午档时，下次开庭落在次日上午档", () => {
    expect(nextFixedEventClock("court_session", { day: 1, period: 0 })).toMatchObject({ day: 1, period: 1 });
    expect(nextFixedEventClock("court_session", { day: 1, period: 2 })).toMatchObject({ day: 2, period: 1 });
    expect(nextFixedEventClock("court_session", { day: 1, period: 5 })).toMatchObject({ day: 2, period: 1 });
  });
});

describe("NPC 日程解离态", () => {
  it("公堂开庭期间，主审/原告/被告进入开庭解离态并锁死常规私交", () => {
    const state = queryNpcDetachState({
      name: "裴肃",
      scene: "court",
      clock: { day: 1, period: 1 },
      trial: {
        status: "hearing",
        judge: "裴肃",
        plaintiff: "陆青",
        defendant: "桑行",
        witnesses: ["杜闻舟"],
      },
    });
    expect(state.detached).toBe(true);
    expect(state.kind).toBe("in_trial");
    expect(state.label).toBe("开庭");
    expect(isActionLockedBySchedule(state, "chat")).toBe(true);
    expect(isActionLockedBySchedule(state, "trade")).toBe(true);
    expect(isActionLockedBySchedule(state, "gift")).toBe(true);
    expect(isActionLockedBySchedule(state, "touch")).toBe(true);
    expect(state.allowedActions.map((a) => a.label)).toContain("旁听");
    expect(state.allowedActions.map((a) => a.label)).toContain("递话");
    expect(state.interruptLabel).toBe("打断");
  });

  it("开庭前候审人员进入候审解离态，提示词明确自身职责", () => {
    const state = queryNpcDetachState({
      name: "陆青",
      scene: "court",
      clock: { day: 1, period: 0 },
      trial: {
        status: "scheduled",
        judge: "裴肃",
        plaintiff: "陆青",
        defendant: "桑行",
        witnesses: [],
      },
    });
    expect(state.detached).toBe(true);
    expect(state.kind).toBe("awaiting_trial");
    expect(state.label).toBe("候审");
    const prompt = buildNpcSchedulePrompt("陆青", state);
    expect(prompt).toContain("候审");
    expect(prompt).toContain("陆青");
    expect(prompt).toContain("公堂");
  });

  it("巡夜/当值人员进入当值解离态，闭关记录进入闭关解离态", () => {
    const guard = queryNpcDetachState({
      name: "铁牛",
      scene: "town",
      clock: { day: 1, period: 5 },
      onDutyNames: ["铁牛"],
    });
    expect(guard.detached).toBe(true);
    expect(guard.kind).toBe("on_duty");
    expect(guard.label).toBe("当值");

    const secluded = queryNpcDetachState({
      name: "白蘅",
      scene: "courtyard",
      clock: { day: 1, period: 2 },
      secludedNames: ["白蘅"],
    });
    expect(secluded.detached).toBe(true);
    expect(secluded.kind).toBe("secluded");
    expect(secluded.label).toBe("闭关");
  });

  it("无差事的常规在场角色不解离，不锁常规私交，提示词为空", () => {
    const map = resolveSceneSchedule({
      names: ["白蘅", "铁牛"],
      scene: "rain",
      clock: { day: 1, period: 2 },
      onDutyNames: ["铁牛"],
    });
    expect(map["白蘅"].detached).toBe(false);
    expect(isActionLockedBySchedule(map["白蘅"], "chat")).toBe(false);
    expect(buildNpcSchedulePrompt("白蘅", map["白蘅"])).toBe("");
    expect(map["铁牛"].detached).toBe(true);
  });
});
