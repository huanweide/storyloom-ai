import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8").replace(/\r\n/g, "\n");

describe("v3.95 出行推演接线契约", () => {
  it("行动路由解析并传递 townTravel，且出行推演不被 JEV 前置拦截或误判为轻回合", () => {
    const src = read("src/app/api/game/action/route.ts");
    expect(src).toContain("normalizeTownTravelRequest(body.townTravel)");
    expect(src).toContain("!isPass && !townTravel");
    expect(src).toContain("Boolean(townTravel)");
    expect(src).toContain("townTravel,");
  });

  it("引擎注入出行推演提示词、剥离标记、按判定落地点并把 townTravel 回传前端", () => {
    const src = read("src/core/game/game-engine.ts");
    expect(src).toContain("buildTownTravelPrompt(input.townTravel");
    expect(src).toContain("resolveTownTravelOutcome(input.townTravel, parsed.narrative)");
    expect(src).toContain("parsed.narrative = townTravelOutcome.cleanNarrative");
    expect(src).toContain("if (input.townTravel) {\n      return { note: \"\", spokenTo: \"\", to: \"\", plan: null");
    // 只有实际听闻或已知去处能开启行程；普通正文不能绕回旧的地名猜测。
    expect(src).toContain("permitsTravel(destinations, input.travelTo, input.townTravel)");
    expect(src).toContain("spokenTravel(input.actionText");
    expect(src).not.toContain("extractDestination(input.actionText");
    expect(src).not.toContain("const saidTo = detectTravelIntent(");
    expect(src).toContain("const placeRescue = input.townTravel");
    expect(src).toContain("nextPlaces = travelTo(nextPlaces, input.townTravel.destination || TOWN_DESTINATION, newRound).next");
    expect(src).toContain("nextPlaces = travelTo(nextPlaces, input.townTravel.returnTo, newRound).next");
    expect(src).toContain("...(townTravelOutcome ? { townTravel: townTravelOutcome } : {})");
  });

  it("城镇与暗牢面板写入的事件都是待消费（turnId:null + source:panel），返程主正文才能读到", () => {
    const town = read("src/app/api/game/world/town/route.ts");
    const dungeon = read("src/app/api/game/world/dungeon/route.ts");
    expect(town).toContain("turnId: null,");
    expect(town).toContain('action: "town:chat"');
    expect(dungeon).toMatch(/turnId: null,\s*\n\s*source: "panel",\s*\n\s*action: buttonId/);
    expect(dungeon).toContain('action: "dungeon:chat"');
    expect((dungeon.match(/turnId: null/g) || []).length).toBeGreaterThanOrEqual(4);
    expect((dungeon.match(/source: "panel"/g) || []).length).toBeGreaterThanOrEqual(4);
  });

  it("前端：点坊市先弹确认框（可选提示词/强行突围），成行后打开面板；被拦可换说辞再试/突围/留在正文；关闭面板自动推演归途", () => {
    const src = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(src).toContain("onClick={openTownPanel}");
    expect(src).toContain("是否前往坊市？");
    expect(src).toContain("townTravel: { kind: \"depart\", destination: \"坊市\", attempt: safeAttempt, ...(hint ? { hint } : {}), mode }");
    expect(src).toContain("if (outcome?.arrived) {");
    expect(src).toContain("setMarketOpen(true);");
    expect(src).toContain('toastSuccess("已抵达坊市")');
    expect(src).toContain("setTownTrip({ stage: \"blocked\", attempts: safeAttempt, originPlace, reason });");
    expect(src).toContain("confirmTownDeparture(\"force\")");
    expect(src).toContain("强行突围");
    expect(src).toContain("留在正文");
    expect(src).not.toContain("继续设法脱身（第 {townTrip.attempts + 1} 次）");
    expect(src).toContain("onClick={cancelTownDeparture}");
    expect(src).toContain("hooks?.onDone?.(done);");
    expect(src).toContain('townTravel: { kind: "return", returnTo: originPlace || "" }');
    expect(src).toContain("onClose={handleTownPanelClose}");
    expect(src).toContain("isPlaceInsideTown(originPlace)");
    expect(src).toContain('setTownTrip({ stage: "idle", attempts: 0 });');
    expect(src).not.toContain('if (trip.stage === "inside" || trip.stage === "returning") {\n      void runTownReturn(origin);');
  });
});
