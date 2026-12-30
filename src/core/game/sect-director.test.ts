import { expect, it } from "vitest";
import { prepareSect, reviewConduct } from "./sect-director";
import { createSect, settleSects, type SectWorld } from "./sect-life";
import { parseExtensions } from "./session-extensions";
import { appendEvent } from "./world-memory";

it("旧档能补入组织，模型不能补造处置对象、证人和门规", async () => {
  const w: SectWorld = {
    ext: parseExtensions({}),
    me: "过客",
    sheets: {},
    items: [],
    session: "s",
    round: 24,
    day: 7,
  };
  const plan = await prepareSect(w.ext, w.round, w.session, w.me, w.sheets, async () => "");
  const o = createSect(w, { ...plan, creed: "不得将药材卖给城南铺子" });
  const [actor, witness] = o.members.map((m) => m.name);
  w.ext.npcEvents = appendEvent([], {
    kind: "panel",
    action: "sell",
    outcome: "completed",
    round: w.round,
    line: "售药给城南铺子",
    who: [actor],
    knownBy: [actor],
  });
  const event = w.ext.npcEvents[0].id;
  const generate = async () =>
    JSON.stringify({
      breaches: [
        { event, rule: "伪造" },
        { event, rule: o.creed },
        { event: "伪造", rule: o.creed },
      ],
    });
  expect(await reviewConduct(w.ext, w.sheets, w.round, generate)).toHaveLength(0);
  w.ext.npcEvents[0].knownBy.push(witness);
  w.round++;
  w.reviewed = await reviewConduct(w.ext, w.sheets, w.round, generate);
  expect(w.reviewed).toEqual([{ event, order: o.id, rule: o.creed }]);
  settleSects(w);
  expect(o.society?.cases[0]).toMatchObject({ actor, witness, rule: o.creed, stage: "reported" });
});

it("模型提议中拒签者保留拒绝，不能被自动补齐", async () => {
  const result = await prepareSect(parseExtensions({}), 2, "s", "过客", {}, async () =>
    JSON.stringify({
      name: "炸天帮",
      creed: "只收战斗好手",
      members: [{ name: "连平", consent: false }],
    }),
  );
  expect(result).toBeUndefined();
});
it("上游返回非文字时不打断玩家回合，也不能代替角色同意立派",async()=>{
  const ext=parseExtensions({});
  for(const raw of [{content:""},null,{name:"伪造门派",members:[{name:"路人",consent:true}]}]){
    await expect(prepareSect(ext,2,"book","过客",{},async()=>raw as unknown as string)).resolves.toBeUndefined();
    expect(ext.orders).toBeUndefined();
  }
});
