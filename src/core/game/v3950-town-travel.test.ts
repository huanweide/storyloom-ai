import { describe, expect, it } from "vitest";
import {
  TOWN_DESTINATION,
  buildTownTravelPrompt,
  extractTownTravelMarker,
  normalizeTownTravelRequest,
  resolveTownTravelOutcome,
  townTravelActionText,
} from "./town-travel";

describe("v3.95 城镇出行推演：标记与结果判定", () => {
  it("前往前支持可选提示词、顺势放行与强行突围，且不强加死板阻力或次数感", () => {
    const p1 = buildTownTravelPrompt({ kind: "depart", destination: TOWN_DESTINATION, attempt: 1 }, { playerName: "阮白" });
    expect(p1).toContain("坊市出行推演");
    expect(p1).toContain("阮白");
    expect(p1).toContain("直接自然放行");
    expect(p1).toContain("[[TRAVEL:ARRIVED]]");
    expect(p1).toContain("[[TRAVEL:BLOCKED:一句原因]]");

    const ph = buildTownTravelPrompt({ kind: "depart", destination: "坊市", attempt: 1, hint: "先找周伯同行，借口去买衣服" });
    expect(ph).toContain("先找周伯同行，借口去买衣服");

    const pf = buildTownTravelPrompt({ kind: "depart", destination: "坊市", attempt: 2, mode: "force" });
    expect(pf).toContain("强行突围模式");
    expect(pf).toContain("留下代价");
    expect(pf).not.toContain("第 2 次脱身尝试");
  });

  it("返程提示词要求按最近状态、衣着束缚、记忆与待消费事件承接，不许同行毫无反应", () => {
    const p = buildTownTravelPrompt({ kind: "return", returnTo: "听雨轩" });
    expect(p).toContain("城镇返程承接");
    expect(p).toContain("听雨轩");
    expect(p).toContain("待正文消费事件");
    expect(p).toContain("记忆");
    expect(p).toContain("不许所有人毫无反应");
    expect(p).toContain("[[TRAVEL:RETURNED]]");
  });

  it("剥离隐藏标记并取最后一个作为结论", () => {
    const raw = "她刚踏进城门口。\n[[TRAVEL:BLOCKED:阿砚拉住她的袖口]]\n她回头看了一眼。\n[[TRAVEL:ARRIVED]]\n";
    const ex = extractTownTravelMarker(raw);
    expect(ex.status).toBe("ARRIVED");
    expect(ex.clean).not.toContain("[[TRAVEL");
    expect(ex.clean).toContain("她刚踏进城门口。");
    expect(ex.clean).toContain("她回头看了一眼。");

    const blocked = extractTownTravelMarker("没能走成。[[TRAVEL:BLOCKED：被堵在门口]]");
    expect(blocked.status).toBe("BLOCKED");
    expect(blocked.reason).toBe("被堵在门口");
  });

  it("前往：明确 ARRIVED 才算走成；BLOCKED 保留原因并停住；无标记时按最后出现的信号保守兜底", () => {
    const ok = resolveTownTravelOutcome({ kind: "depart", destination: "坊市", attempt: 1 }, "她交代完毕，独自出了院门，一路来到坊市。\n[[TRAVEL:ARRIVED]]");
    expect(ok.arrived).toBe(true);
    expect(ok.kind).toBe("depart");
    expect(ok.reason).toBe("");
    expect(ok.source).toBe("marker");
    expect(ok.cleanNarrative).not.toContain("TRAVEL");

    const no = resolveTownTravelOutcome({ kind: "depart", destination: "坊市", attempt: 2 }, "阿砚按住她的肩，没让她出门。\n[[TRAVEL:BLOCKED:阿砚不许她离开]]");
    expect(no.arrived).toBe(false);
    expect(no.reason).toBe("阿砚不许她离开");
    expect(no.source).toBe("marker");

    const fallbackBlocked = resolveTownTravelOutcome({ kind: "depart", destination: "坊市", attempt: 1 }, "门刚开一条缝，就被守门的婆子拦住，没能走成。");
    expect(fallbackBlocked.arrived).toBe(false);
    expect(fallbackBlocked.source).toBe("fallback");
    expect(fallbackBlocked.reason).toContain("拦住");

    const fallbackOk = resolveTownTravelOutcome({ kind: "depart", destination: "坊市", attempt: 3 }, "她先被拦了一下，随后趁对方转身溜出院门，一路来到坊市。");
    expect(fallbackOk.arrived).toBe(true);
    expect(fallbackOk.source).toBe("fallback");

    const fallbackNoSignal = resolveTownTravelOutcome({ kind: "depart", destination: "坊市", attempt: 1 }, "风从窗缝里吹进来，烛火晃了一下。");
    expect(fallbackNoSignal.arrived).toBe(false);
    expect(fallbackNoSignal.reason).toBeTruthy();
  });

  it("返程恒为已回到正文，剥掉标记后保留干净正文", () => {
    const r = resolveTownTravelOutcome({ kind: "return", returnTo: "听雨轩" }, "她推门进屋，满屋的人同时抬起头来。\n[[TRAVEL:RETURNED]]");
    expect(r.kind).toBe("return");
    expect(r.arrived).toBe(true);
    expect(r.source).toBe("marker");
    expect(r.cleanNarrative).toBe("她推门进屋，满屋的人同时抬起头来。");
  });

  it("请求规范化：只认 depart/return；目的地与回程地限长；attempt 限幅", () => {
    expect(normalizeTownTravelRequest(null)).toBeUndefined();
    expect(normalizeTownTravelRequest({ kind: "jump" })).toBeUndefined();
    expect(normalizeTownTravelRequest({ kind: "depart", destination: "  ", attempt: 99, hint: "慢慢走", mode: "force" })).toEqual({ kind: "depart", destination: "坊市", attempt: 20, hint: "慢慢走", mode: "force" });
    expect(normalizeTownTravelRequest({ kind: "return", returnTo: " 听雨轩 " })).toEqual({ kind: "return", returnTo: "听雨轩" });
    expect(townTravelActionText("depart", { hint: "借口买衣服" })).toContain("借口买衣服");
    expect(townTravelActionText("depart", { mode: "force" })).toContain("强行突围");
    expect(townTravelActionText("return")).toContain("回来");
  });
});
