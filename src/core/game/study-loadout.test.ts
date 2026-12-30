import { it, expect } from "vitest";
import { begin, step, view, resolveExchange, type Context } from "./battle-exchange";
import { buildFighterProfile, choicesForFighter } from "./arena";
import { artRows, visualFor, battleStats, currentSlots, changeSlots, previewArt, canRelease, impactOf } from "./study-loadout";

const names=["落霞掌","青霜拳","燃木掌","破云指","雨隙指","断念拳","九阳真经","开锁","听火锻法","眼神","鉴宝"];
function ctx():Context {
 return {sessionId:"试招",sagaId:"江湖",round:1,me:"陆云",ext:{places:{current:"前院"}},
 items:[{name:"玄铁甲",category:"armor",owner:"主角",quantity:1,equipped:true,effect:{def:5}}],
 sheets:{陆云:{name:"陆云",location:"前院",abilities:[...names],speed:42},青竹:{name:"青竹",location:"前院",speed:1}}};
}
it("每类五格，拒绝重复、跨类、未学、被动与第六项；旧档自动选前五",()=>{
 const c=ctx(),s=c.sheets.陆云;
 expect(currentSlots(s).martial).toEqual(names.slice(0,5));
 expect(currentSlots(s).shadow).toEqual(["开锁"]);
 expect(currentSlots(s).craft).toEqual(["听火锻法"]);
 for (const v of [names.slice(0,6),["听火锻法"],["开锁"],["九阳真经"],["假招"],["雨隙指","雨隙指"]])
   expect(()=>changeSlots(s,"martial",v,0)).toThrow();
 changeSlots(s,"martial",["断念拳","落霞掌"],0);
 expect(()=>changeSlots(s,"martial",[],0)).toThrow();
 expect(currentSlots(JSON.parse(JSON.stringify(s))).martial).toEqual(["断念拳","落霞掌"]);
 expect(artRows(s).find(x=>x.name==="九阳真经")?.passive).toBe(true);
});
it("盔甲、内功真实叠加；旧档、试驾与切磋开场同一算式，破损或别人的甲无效",()=>{
 const c=ctx(),s=c.sheets.陆云;
 const bare={...s,abilities:names.filter(x=>x!=="九阳真经")};
 const base=battleStats(bare,[]),armored=battleStats(bare,c.items);
 const forecast=previewArt(bare,c.items,"九阳真经");
 expect(forecast.hp).toBeGreaterThan(armored.hp);
 expect(forecast.qi).toBeGreaterThan(armored.qi);
 expect(armored.hp).toBeGreaterThan(base.hp);
 expect(bare.abilities).not.toContain("九阳真经");
 expect(battleStats(s,c.items)).toEqual(forecast);
 expect(battleStats(s,[...c.items,...c.items])).toEqual(forecast);
 for(const change of [{owner:"外人"},{equipped:false},{damaged:true}])
   expect(battleStats(bare,[{...c.items[0],...change}])).toEqual(base);
 const b=begin(c,{left:["陆云"],right:["青竹"],mode:"spar"});
 expect(b.fighters[0]).toMatchObject({hp:forecast.hp,max:forecast.hp,qi:forecast.qi,maxQi:forecast.qi});
 expect(view(c,b).skills).not.toContain("九阳真经");
 expect(view(c,b).skills).not.toContain("断念拳");
 expect(choicesForFighter(buildFighterProfile("陆云",s),"spar").filter(x=>x.kind==="ability")).toHaveLength(6);
 const act=(skill:string)=>step(c,b,{kind:"attack",target:"p1",skill,battleId:b.id,revision:b.revision});
 expect(()=>act("九阳真经")).toThrow();
 expect(()=>act("断念拳")).toThrow();
 const next=act("雨隙指");
 expect(next.fighters[0].qi).toBeLessThan(forecast.qi);
 expect(next.fighters[1].hp).toBeLessThan(100);
});
it("旧卡未登堂不能装，五种门类可独立装卸，空栏不自动补回",()=>{
 const s=ctx().sheets.陆云;
 s.study={lessons:[{source:"teach",name:"断念拳",xp:1,need:3,stage:"初窥"}]};
 expect(()=>changeSlots(s,"martial",["断念拳"],0)).toThrow();
 changeSlots(s,"martial",[],0);
 expect(currentSlots(s).martial).toEqual([]);
 expect(currentSlots(s).intellect).toEqual(["鉴宝"]);
});
it("落空、招架、命中分开；土狼时间只容许同一拍的短暂越界",()=>{
 expect(impactOf({move:"雨隙指",damage:0,effect:"闪避"})).toBe("evade");
 expect(impactOf({move:"雨隙指",damage:3,effect:"招架"})).toBe("guard");
 expect(impactOf({move:"雨隙指",damage:23,effect:"受击"})).toBe("hit");
 expect(canRelease(80,8,8)).toBe(true);
 expect(canRelease(160,8,8)).toBe(false);
 expect(canRelease(80,8,9)).toBe(false);
});

it("出招按形分类，未知每一击重抽，招架和闪身保留实况",()=>{
  expect(visualFor("一阳指","hit")).toBe("ranged");
  expect(visualFor("回浪剑","hit")).toBe("attack");
  expect(visualFor("飞刀","hit")).toBe("hidden");
  expect(visualFor("无相步","hit")).toBe("light");
  expect(visualFor("金钟罩","hit")).toBe("guard");
  expect(visualFor("龙神功","hit","暗器")).toBe("hidden");
  expect(visualFor("龙神功","hit","未知",()=>0)).not.toBe(visualFor("龙神功","hit","未知",()=>.99));
  expect(visualFor("飞刀","guard","ranged")).toBe("guard");
  expect(visualFor("一阳指","evade")).toBe("light");
});
it("应对模型只提供画面分类，非法特效忽略，战损相同",async()=>{
  async function strike(fx:string) {
    const c=ctx();
    c.sheets.陆云.abilities=["龙神功"];
    const b=begin(c,{left:["陆云"],right:["青竹"],mode:"spar"});
    const result=await resolveExchange(c,b,{kind:"attack",target:"p1",skill:"龙神功",battleId:b.id,revision:b.revision},
      async()=>JSON.stringify({action:"pass",fx}));
    return result.rounds.at(-1)!.moves[0];
  }
  const move=await strike("暗器");
  const invalid=await strike("非法类别");
  expect(move.effects?.fx).toBe("hidden");
  expect(invalid.effects?.fx).toBeUndefined();
  expect(move.damage).toBe(invalid.damage);
});

it("无相步只用于脱战，主动守势和轻功各有独立战报",()=>{
  const c=ctx();
  c.sheets.陆云.abilities=["无相步"];
  const b=begin(c,{left:["陆云"],right:["青竹"],mode:"spar"});
  const cmd={target:"p1",battleId:b.id,revision:b.revision};
  expect(()=>step(c,b,{...cmd,kind:"attack",skill:"无相步"})).toThrow();
  expect(step(c,b,{...cmd,kind:"defend"}).rounds.flatMap(r=>r.moves)).toContainEqual(expect.objectContaining({effect:"防御"}));
  expect(step(c,b,{...cmd,kind:"run",skill:"无相步"}).rounds.flatMap(r=>r.moves)).toContainEqual(expect.objectContaining({effect:"闪避",move:"无相步"}));
});
