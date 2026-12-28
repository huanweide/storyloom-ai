import { describe, expect, it, vi } from "vitest";
import { defaultAttire, markPoint, normalizeAttire, type MarkPoint } from "@/core/game/attire";
import { addAttireMark } from "@/core/game/mark-heal";
import { impactMark } from "@/components/game/saga/use-doll-marks";
import { POST } from "@/app/api/game/world/dungeon/route";

const fixture = vi.hoisted(() => ({
  load: vi.fn(), update: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({prisma:{gameSession:{findUnique:fixture.load}}}));
vi.mock("@/core/game/state-write", () => ({
  stateWriter:{updateSheets:fixture.update}, StateWriteError:class extends Error {},
}));

const point: MarkPoint = [.24, 1.22, -.01];
const hit = impactMark("whip", {spot:"handL", count:1, point});
describe("自由落点和人物卡", () => {
  it("按部位合并，重载保留最近一次落点，旧记录可读", () => {
    let a = addAttireMark(defaultAttire(), hit).attire;
    a = addAttireMark(a, hit).attire;
    a = addAttireMark(a, {...hit, point:[.25,1.22,-.01]}).attire;
    a = addAttireMark(a, "掌印·右臀").attire;
    const marks = normalizeAttire(JSON.parse(JSON.stringify(a))).marks!;
    expect(marks).toHaveLength(2);
    expect(marks[0]).toMatchObject({part:"左手",count:3,grade:"heavy",point:[.25,1.22,-.01]});
    expect(marks[1].point).toBeUndefined();
  });
  it("区分头、颈和两侧手足，拒绝超界和无效坐标", () => {
    expect(impactMark("whip",{spot:"buttL",count:1})).toMatchObject({kind:"鞭痕",part:"左臀"});
    expect(["head","neck","footL","footR","handL","handR"].map(spot =>
      impactMark("whip",{spot,count:1}).part)).toEqual(["头面","颈部","左足","右足","左手","右手"]);
    for(const invalid of [[0,1],[0,1,NaN],[2,1,0],[0,-1,0],["0",0,0]]) expect(markPoint(invalid)).toBeUndefined();
  });
  it("同一会话仅写入仍在地牢的角色，校验整个批次",async () => {
    const sheets={甲:{age:26,consent:true,relationState:{imprisoned:true}},乙:{age:25,consent:true}};
    fixture.load.mockResolvedValue({sagaId:"s",saga:{playAsName:"乙",characterSheets:sheets},extensions:{},currentRound:1});
    let present=true;
    fixture.update.mockImplementation(async (id,fn)=>{
      expect(id).toBe("s");
      return fn({sheets:present?sheets:{甲:{},乙:{}}});
    });
    const submit=(marks:unknown[])=>POST(new Request("http://localhost/api/game/world/dungeon",{
      method:"POST",body:JSON.stringify({action:"mark",sessionId:"local",with:"甲",marks})}));
    expect((await submit([hit,{...hit,point:[4,0,0]}])).status).toBe(400);
    expect(fixture.update).not.toHaveBeenCalled();
    const r=await submit([hit,hit]);
    expect(r.status).toBe(200);
    expect((await r.json()).marks[0]).toMatchObject({part:"左手",point,count:2});
    const palm=impactMark("hand",{spot:"buttL",count:1,point:[.07,.87,-.12]});
    const front=impactMark("whip",{spot:"pelvic",count:1,point:[0,.867,.059]});
    const mixed=await submit([palm,palm,front]);
    expect(mixed.status).toBe(200);
    expect((await mixed.json()).marks).toMatchObject([
      {kind:"掌印",part:"左臀",count:2,traces:[palm.point,palm.point]},
      {kind:"鞭痕",part:"外阴",point:front.point}
    ]);
    expect((await submit([{...palm,kind:"未知"}])).status).toBe(400);
    // 本场确认无法覆盖明确拒绝或未成年，拒绝后恢复条件再测离场。
    sheets.甲.consent=false;
    expect((await submit([hit])).status).toBe(409);
    sheets.甲.consent=true;
    sheets.甲.age=17;
    expect((await submit([hit])).status).toBe(409);
    sheets.甲.age=26;
    present=false;
    expect((await submit([hit])).status).toBe(409);
  });
});
