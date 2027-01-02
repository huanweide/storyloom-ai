import { describe, expect, it } from "vitest";
import { begin, ledger, step } from "./battle-exchange";
import { buildWantedMarks } from "./justice-marks";
import { eventsOf } from "./world-memory";
import { mergeExtensions, parseExtensions } from "./session-extensions";
import { shadowView, performShadow, type ShadowContext } from "./shadow-actions";

function street(): ShadowContext {
  return {
    sessionId: "shadow", sagaId: "book", round: 3, me: "沈青", place: "西市",
    present: ["宋七", "方九"], day: 1, skill: 1, luck: 0,
    sheets: {
      沈青: { speed: 40, place: "西市" },
      宋七: { money: 4, place: "西市", relationState: { history: ["旧识"] } },
      方九: { place: "西市" },
    },
    ext: { townBag: { 面具: 1 }, economy: { wallet: { currency: "灵石", amount: 12 } } },
    items: [
      { owner: "宋七", name: "密函", quantity: 1, bound: "宋七", source:"家传", category:"other", acquiredRound:1 },
      { owner: "宋七", name: "香囊", quantity: 2, source:"家传", category:"other", acquiredRound:1 },
    ],
  };
}
function act(c: ShadowContext, op: string, die = 20, identity = 20, target = "宋七") {
  return performShadow(c, target, op, shadowView(c, target).token, () => die, () => identity);
}
function reload(c: ShadowContext) {
  c.ext = parseExtensions(JSON.parse(JSON.stringify(mergeExtensions({}, c.ext)))) as ShadowContext["ext"];
}

describe("人物卡暗行", () => {
  it("撤销仅放弃预览，面具持有和旧请求由服务器检查", () => {
    const c = street(), before = structuredClone(c);
    const offer = shadowView(c, "宋七");
    expect(c).toEqual(before);
    act(c, "mask");
    reload(c);
    expect(c.ext.justice.masked).toBe(true);
    expect(() => performShadow(c, "宋七", "cash", offer.token)).toThrow();
    act(c, "unmask");
    c.ext.townBag = {};
    expect(() => act(c, "mask")).toThrow(/面具/);
  });

  it("只取实有的钱，双方账一致，重放和读档换目标物都不能再领", () => {
    const c = street(), offer = shadowView(c, "宋七");
    act(c, "cash");
    reload(c);
    expect(c.sheets.宋七.money).toBe(0);
    expect(c.ext.economy.wallet.amount).toBe(16);
    expect(c.items.find(i => i.owner === "沈青" && i.name === "灵石")?.quantity).toBe(16);
    expect(c.ext.npcEvents[0].line).not.toContain("沈青");
    expect(c.ext.justice.cases[0].identityConfirmed).toBe(false);
    expect(() => performShadow(c, "宋七", "cash", offer.token)).toThrow();
    expect(() => act(c, "item")).toThrow();
    c.day++;
    act(c, "item");
    expect(c.items.filter(i => i.name === "香囊").map(i => [i.owner, i.quantity])).toEqual([["宋七", 1], ["沈青", 1]]);
    expect(c.items[0].owner).toBe("宋七");
  });

  it("失手不转账，沉默的旧识和旁观者只记蒙面人，摘面不倒推旧案", () => {
    const c = street();
    act(c, "mask");
    act(c, "cash", 2, 1);
    act(c, "unmask");
    reload(c);
    expect(c.sheets.宋七.money).toBe(4);
    expect(c.ext.justice.cases[0].identityConfirmed).toBe(false);
    for (const witness of c.present) expect(JSON.stringify(eventsOf(c.ext.npcEvents,witness))).not.toContain("沈青");
    expect(JSON.stringify(buildWantedMarks([], c.ext.justice, c.me, c.round, "灵石"))).not.toContain("沈青");
    expect(c.ext.justice.cases[0].evidence.map((e: any) => e.witnessName)).toEqual(["宋七","方九"]);
  });

  it("大失手面具掉落，现场证人可以指认", () => {
    const c = street();
    act(c, "mask");
    act(c, "item", 1, 1);
    expect(c.ext.justice.masked).toBe(false);
    expect(c.ext.justice.cases[0]).toMatchObject({ maskedAtCrime: true, identityConfirmed: true });
    expect(c.ext.justice.wanted).not.toBe("clear");
    expect(c.items).toEqual(street().items);
  });

  it("蒙面喝阵只有听出声音的旧识能指认，战阵保留匿名身份和操控权", () => {
    const c = street();
    act(c, "mask");
    const result = act(c, "challenge", 20, 1);
    reload(c);
    const b = c.ext.battleMemory.current;
    expect(b.id).toBe(result.battleId);
    expect(ledger(c,b).left).toEqual(["蒙面刺客"]);
    expect(c.ext.justice.cases[0]).toMatchObject({ crime: "assault", identityConfirmed: true });
    const known = eventsOf(c.ext.npcEvents,"宋七").find(e=>e.line.includes("沈青"))!;
    const stranger = eventsOf(c.ext.npcEvents,"方九").find(e=>!e.line.includes("惊呼"))!;
    expect(eventsOf(c.ext.npcEvents,"方九").some(e=>e.line.includes("惊呼"))).toBe(true);
    expect(known.line).toContain("沈青");
    expect(stranger.line).not.toContain("沈青");
    expect(known.knownBy).not.toContain("方九");
    expect(() => act(c, "strike")).toThrow();
    expect(step(c, b, {kind:"defend", battleId:b.id, revision:0}).revision).toBe(1);
  });

  it("战斗摘面只留给当时在场的宋七，复戴行刺不抹掉目击也不泄露给方九",()=>{
    const c=street();
    act(c,"mask");
    const previous=begin(c,{left:[c.me],right:["宋七"]});
    const d=step(c,previous,{kind:"mask",op:"remove",battleId:previous.id,revision:previous.revision});
    step(c,d,{kind:"stop",battleId:d.id,revision:d.revision});
    reload(c);
    act(c,"mask");
    act(c,"strike",20,20);
    expect(c.ext.battleMemory.current.fighters[0]).toMatchObject({covered:true,masked:false,name:c.me});
    expect(c.ext.justice.cases.at(-1)).toMatchObject({identityConfirmed:true});
    expect(eventsOf(c.ext.npcEvents,"宋七")[0].line).toContain(c.me);
    expect(eventsOf(c.ext.npcEvents,"方九")[0].line).not.toContain(c.me);
  });

  it("沉默行刺不靠旧交认人，战报不含真名", () => {
    const c = street();
    act(c, "mask");
    act(c, "strike", 20, 1);
    const battle = ledger(c, c.ext.battleMemory.current);
    expect(JSON.stringify(battle.rounds)).not.toContain("沈青");
    expect(c.ext.justice.cases[0].identityConfirmed).toBe(false);
  });

  it("本人曾与玩家交谈才算旧识，旁听传闻不算", () => {
    const c = street();
    c.sheets.宋七.relationState = {};
    c.ext.npcEvents = [
      {kind:"talk", who:["沈青","宋七"], knownBy:["沈青","宋七"], line:"交谈过", round:1, id:"first"},
      {kind:"rumor", who:["沈青","方九"], knownBy:["方九"], line:"传闻", round:1, id:"second"},
    ];
    act(c, "mask");
    act(c, "challenge", 20, 1);
    const [first, second] = c.ext.justice.cases[0].evidence;
    expect(first.text).toContain("沈青");
    expect(second.text).not.toContain("沈青");
  });

  it("踩点存档后只对同地同日的本人有效，默袭带入一次守势", () => {
    const c = street();
    act(c, "scout");
    reload(c);
    expect(c.ext.justice.cases).toEqual([]);
    expect(shadowView(c, "宋七").prepared).toBe(true);
    expect(shadowView(c, "方九").prepared).toBe(false);
    expect(() => act(c,"scout")).toThrow();
    const elsewhere = structuredClone(c);
    elsewhere.place = "渡口";
    expect(shadowView(elsewhere, "宋七").prepared).toBe(false);
    const later = structuredClone(c);
    later.day++;
    expect(shadowView(later,"宋七").prepared).toBe(false);
    const otherSession = structuredClone(c);
    otherSession.sessionId = "新章";
    expect(shadowView(otherSession,"宋七").prepared).toBe(false);
    const loud = structuredClone(c);
    act(loud,"challenge");
    expect(loud.ext.battleMemory.current.fighters[0].guard).toBeFalsy();
    act(c,"mask");
    act(c,"strike");
    reload(c);
    expect(c.ext.justice.shadow.scout).toBeUndefined();
    expect(c.ext.battleMemory.current.fighters[0].guard).toBe(true);
    expect(c.ext.battleMemory.current.fighters[0].name).toBe("蒙面刺客");
    expect(JSON.stringify(c.ext.justice.cases)).not.toContain("沈青");
  });

  it("唯一现场物、地契和损坏的重号货不从随身口袋转走", () => {
    const c=street(), row=c.items[1];
    c.items=[{...row,category:"deed"},{...row,category:"title"},
      Object.assign({...row},{sceneKey:"市集.1"}),{...row,tradeLot:"lot:7"},{...row,tradeLot:"lot:7"}];
    expect(shadowView(c,"宋七").item).toBe(false);
    expect(()=>act(c,"item")).toThrow();
    expect(c.ext.justice).toBeUndefined();
  });

  it("分出一件还能交还原主，保留蒙面记忆、原案与旧货号，不能再领", () => {
    const c=street();
    c.items[1].tradeLot="lot:2";
    act(c,"mask");
    act(c,"item");
    reload(c);
    const item=c.items.find(i=>i.owner==="沈青" && i.name==="香囊")!;
    expect(item.tradeLot).toMatch(/^lot:/);
    expect(item.tradeLot).not.toEqual("lot:2");
    expect(shadowView(c,"方九").lost).toBeUndefined();
    expect(()=>act(c,"return",20,20,"方九")).toThrow();
    expect(shadowView(c,"宋七").lost).toBe("香囊");
    const old=shadowView(c,"宋七").token;
    const hold=structuredClone(c);
    hold.items=hold.items.filter(i=>i.owner!=="沈青");
    expect(()=>performShadow(hold,"宋七","return",old)).toThrow();
    act(c,"return");
    reload(c);
    expect(c.items.filter(i=>i.name==="香囊" && i.owner==="宋七" && !i.hidden).reduce((n,i)=>n+i.quantity,0)).toBe(2);
    expect(item.source).toBe("失而复得");
    expect(item.from).toContain("蒙面");
    expect(c.ext.justice.cases).toHaveLength(1);
    expect(c.ext.justice.cases[0].identityConfirmed).toBe(false);
    expect(c.ext.npcEvents.at(-1).line).toContain("归还");
    for (const witness of c.present) expect(JSON.stringify(eventsOf(c.ext.npcEvents,witness))).not.toContain("沈青");
    expect(()=>performShadow(c,"宋七","return",old)).toThrow();
    expect(()=>act(c,"return")).toThrow();
    expect(()=>act(c,"item")).toThrow();
  });

  it("目标离场、已故、空袋和冒用目标都不可落账", () => {
    const c = street();
    const offer = shadowView(c, "宋七");
    expect(() => performShadow(c, "方九", "strike", offer.token)).toThrow();
    c.present = [];
    expect(() => act(c, "cash")).toThrow();
    c.present = ["宋七"];
    c.sheets.宋七.dead = true;
    expect(() => act(c, "strike")).toThrow();
    c.sheets.宋七 = { money: 0 };
    expect(() => act(c, "cash")).toThrow();
    expect(c.ext.justice).toBeUndefined();
  });
});
