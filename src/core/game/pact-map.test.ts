import { describe, expect, it } from "vitest";
import { registerPactPlaces, indexPactPins, journeyDeadline, type PactPin } from "./pact-map";
import { normalizePlaces, travelTo } from "./place-ledger";
import { buildPlaceTree } from "./place-tree";
import { estimateTravel } from "./travel";
import { advanceJourney, normalizeJourney } from "./scene-coherence";

const pins: PactPin[] = [
  { id: "a", title: "送匣", name: "照水阁", parent: "桃花宗", until: 3 },
  { id: "b", title: "寻人", name: "北门", parent: "鬼城", until: 2 },
  { id: "c", title: "护送", name: "照水阁", parent: "桃花宗" },
];
const before = normalizePlaces({ current: "栖云酒楼", known: ["云津渡", "栖云酒楼"], parents: { 栖云酒楼: "云津渡" } });

describe("约定落点", () => {
  it("查图不移动，不重建，真实父级和地名保留", () => {
    const places = registerPactPlaces(before, pins);
    expect(before.known).toHaveLength(2);
    expect(places.current).toBe("栖云酒楼");
    expect(places.visits).toEqual({});
    expect(registerPactPlaces(places, pins)).toEqual(places);
    expect(places.known).toEqual(expect.arrayContaining(["桃花宗", "桃花宗山门", "照水阁", "鬼城", "北门", "鬼市", "鬼城渡口"]));
    expect(places.parents).toMatchObject({ 栖云酒楼: "云津渡", 照水阁: "桃花宗", 北门: "鬼城" });
    const tree = buildPlaceTree(places.known, places.parents);
    const all = indexPactPins(pins, tree.nodes);
    expect(all.get("桃花宗")?.length).toBe(2);
    expect(all.get("照水阁")?.length).toBe(2);
    expect(all.get("北门")?.length).toBe(1);
    expect(indexPactPins([], tree.nodes).size).toBe(0);
  });

  it("不同意覆盖旧父级，不以名字相近挪动玩家，不接收伪造的地名键", () => {
    const p = registerPactPlaces(normalizePlaces({ current: "山门", known: ["山门","归一宗","照水阁"], parents: { 照水阁: "归一宗" }}),
      [...pins, { ...pins[0], name: "__proto__" }, { ...pins[0], name: "constructor" }]);
    expect(p.current).toBe("山门");
    expect(p.parents?.照水阁).toBe("归一宗");
    expect(p.known).not.toContain("__proto__");
    expect(p.known).not.toContain("constructor");
  });

  it("目的地尚未入册时也能以未知起点估计行程，不把未知当已到", () => {
    expect(estimateTravel(buildPlaceTree(["鬼城"]),"","鬼城").steps).toBeGreaterThan(1);
    expect(estimateTravel(buildPlaceTree(["鬼城"]),"鬼城","鬼城").steps).toBe(0);
  });

  it("屋内目标实际入住前需通报，读档、查看、只催赶路均不越过门禁", () => {
    const places = registerPactPlaces(before, pins);
    const tree = buildPlaceTree(places.known, places.parents);
    const estimate = estimateTravel(tree, places.current, "照水阁");
    expect(estimate.entry).toBe("桃花宗山门");
    let first = advanceJourney({ estimate, existing: null, round: 1 });
    expect(first.arrived).toBe(false);
    for(let n=2;n<=6 && !first.nextJourney?.interruption;n++) {
      first = advanceJourney({ estimate, existing:first.nextJourney, round:n });
    }
    expect(first.waypoint).toBe("桃花宗山门");
    const saved = normalizeJourney(JSON.parse(JSON.stringify(first.nextJourney)));
    const here = travelTo(places, "桃花宗山门", 4).next;
    const last = estimateTravel(tree, here.current, "照水阁");
    const pause = advanceJourney({ estimate: last, existing:saved, round:7, action:"继续赶路" });
    expect(pause.arrived).toBe(false);
    expect(pause.nextJourney?.remainingLegs).toBe(1);
    expect(advanceJourney({estimate:last, existing:saved, round:8, action:"不通报，继续赶路"}).arrived).toBe(false);
    const finish = advanceJourney({ estimate:last, existing:pause.nextJourney, round:8, action:"请守门人通报，继续赶路" });
    expect(finish.arrived).toBe(true);
    expect(finish.nextJourney).toBeNull();
  });

  it("旅途事件按会话、路段和出发轮次稳定，不必每趟发生，解决后才续行", () => {
    const estimate = estimateTravel(buildPlaceTree(["桃花宗", "鬼城"]), "桃花宗", "鬼城");
    const runs = Array.from({length:40}, (_,i) => advanceJourney({estimate, existing:null, round:i+1, seed:"同一档"}));
    const id = runs.findIndex(a => a.nextJourney?.interruption);
    expect(id).toBeGreaterThanOrEqual(0);
    expect(runs.some(a=>!a.nextJourney?.interruption)).toBe(true);
    const start = advanceJourney({estimate, existing:null, round:id+1, seed:"同一档"});
    expect(start.nextJourney).toEqual(runs[id].nextJourney);
    const stable = advanceJourney({estimate, existing:normalizeJourney(start.nextJourney), round:id+2, seed:"同一档", action:"继续赶路"});
    expect(stable.nextJourney?.interruption).toBe(start.nextJourney?.interruption);
    expect(advanceJourney({estimate, existing:stable.nextJourney, round:id+3, seed:"同一档", action:"绕路继续赶路"}).arrived).toBe(true);
  });

  it("近期地点滚动后旧地标仍在，父级任务本身也能展开查看", () => {
    const more = Array.from({length:30},(_,i)=>({id:"p"+i,title:"拜访",name:"明水"+i+"楼",parent:"鬼城"}));
    const p = normalizePlaces(registerPactPlaces(before, [...pins,...more,{id:"z",name:"风雪宗",parent:"青州",title:"拜师"}]));
    expect(p.known.length).toBeLessThanOrEqual(24);
    expect(p.landmarks).toEqual(expect.arrayContaining(["照水阁","风雪宗山门","明水29楼"]));
    expect(p.parents?.风雪宗山门).toBe("风雪宗");
    expect(p.parents?.风雪宗).toBe("青州");
  });

  it("未到中转点前折返按已走路程计算，不能点一下退回起点", () => {
    const route = { from:"云津渡", to:"离州", steps:6, far:true, phrase:"远行" };
    const out = advanceJourney({estimate:route,existing:null,round:1});
    const mid = advanceJourney({estimate:route,existing:out.nextJourney,round:2});
    const home = { ...route, to:"云津渡", steps:0 };
    const back = advanceJourney({estimate:home,existing:mid.nextJourney,round:3});
    expect(back.arrived).toBe(false);
    expect(back.nextJourney?.remainingLegs).toBe(1);
    const end = advanceJourney({estimate:home,existing:normalizeJourney(back.nextJourney),round:4});
    expect(end.arrived).toBe(true);
    expect(end.nextJourney).toBeNull();
  });

  it("按世界时刻与行程给其他约定提示，同日截止不提前判迟", () => {
    const report = journeyDeadline({day:2,period:5,clockVersion:2},2,pins);
    expect(report.late.map(x=>x.id)).toEqual(["b"]);
  });
});
