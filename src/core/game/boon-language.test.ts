import { it, expect, describe } from "vitest";
import { readBoons, seedBoons, settleBoons, boonContext, coversGain } from "./boon";
import { canStandHere } from "./boon-presence";
import { battleStats, activeMoves } from "./study-loadout";

const hero="陆离";
const source="听风系统";
function setup(){
  return seedBoons({characters:[{name:hero,background:"你已绑定听风系统。"}]},hero);
}
describe("同伴用词与归属",()=>{
  const summons=["叮！","叮叮叮，","【系统提示】","【听风系统】","听风系统提示："];
  const denials=[
    "回春丹还没发放","恭喜张三获得回春丹","获得回春丹的条件是取胜","你未领取回春丹",
    "你本该获得回春丹","你差点获得回春丹","你获得回春丹了吗？","奖励：回春丹（未领取）",
    "你无法获得回春丹","你没有得到回春丹","奖励领取失败：回春丹","获得回春丹后再说",
    "奖励待发放：回春丹","任务奖励为回春丹","你获得回春丹是假消息","你获得回春丹的消息是假的",
    "你将会获得回春丹","你获得回春丹？","你获得负债-1","你获得回春丹×0",
    "宿主可以获得回春丹","获得回春丹，已转交给李四","奖励：回春丹，尚未到账","奖励预览：回春丹",
    "奖励：回春丹，领取人李四","奖励名单：李四获得回春丹","奖励给李四回春丹","你可获得回春丹",
    "奖励已发放给另一位宿主：回春丹","奖励：回春丹，需完成任务才能获得","奖励已撤销：回春丹",
  ];
  for(const head of summons){
    it.each(denials)(head+"%s",line=>{
      expect(readBoons(setup(),hero,head+line).grants).toEqual([]);
    });
    it.each(["恭喜宿主获得三枚回春丹！","宿主获得：回春丹×３","奖励已到账：回春丹×3","陆离获得回春丹三颗","你获得了回春丹*3","获得回春丹 x 3，已放入你的背包。"])(head+"%s",line=>{
      expect(readBoons(setup(),hero,head+line).grants).toMatchObject([{name:"回春丹",amount:3}]);
    });
  }
  it.each(["【叮！获得铜镜×2】","【叮叮叮！恭喜宿主获得铜镜两面！】","耳边传来提示音：叮！恭喜宿主，获得铜镜×2。","叮，任务完成！你获得了铜镜×2！","【听风系统·发放】物品「铜镜」×2。","叮！你获得铜镜×2，收入背包。","叮！获得铜镜×2，四周静了下来。","叮！奖励发放完毕：铜镜×2。"])("%s",text=>{
    expect(readBoons(setup(),hero,text).grants).toMatchObject([{name:"铜镜",amount:2}]);
  });
  it("同名普通物品与传音回执归属",()=>{
    const r=readBoons(setup(),hero,"叮！获得「雷印」。");
    expect(coversGain(r,hero,"雷印","主角")).toBe(true);
    expect(coversGain(r,hero,"雷印","路人")).toBe(false);
    expect(coversGain(r,hero,"雷","主角")).toBe(false);
  });
  it("绑定与发奖同轮",()=>{
    const sheets:Record<string,any>={};
    const text="叮！听风系统绑定成功！\n叮！你获得了《捉影剑谱》秘籍。";
    const r=readBoons(sheets,hero,text);
    expect(r.grants).toMatchObject([{source,kind:"manual",name:"捉影剑谱"}]);
  });
  it("多个来源需点名，旧记忆不重发",()=>{
    const s=setup();
    s.药老={...s[source],name:"药老"};
    expect(readBoons(s,hero,"叮！获得铜镜。").grants).toEqual([]);
    expect(readBoons(s,hero,"【药老·发放】功法《断流》").grants[0].source).toBe("药老");
    expect(readBoons(s,hero,"你想起往事：【药老·发放】功法《断流》").grants).toEqual([]);
  });
  it("漫长旅途保留承诺、限时效果和新技能，读档后继续",()=>{
    let sheets=setup();
    const items:any[]=[];
    for(let i=1;i<=100;i++){
      const text=i===1?"你立誓守住乌江。\n【听风系统·发放】功法《揽月》；增益「铁壁」防御+6。":"你走到第"+i+"个驿站。";
      settleBoons({sheets,hero,items,text,round:i,session:"abc",receipt:readBoons(sheets,hero,text)});
      sheets=JSON.parse(JSON.stringify(sheets));
    }
    const prompt=boonContext(sheets,hero);
    expect(prompt).toContain("守住乌江");
    expect(prompt).toContain("第100个");
    expect(prompt.length).toBeLessThan(2000);
    expect(battleStats(sheets[hero]).guard).toBe(6);
    expect(JSON.stringify(activeMoves(sheets[hero]))).toContain("揽月");
  });
  it("隔空化形、当面相见、离开",()=>{
    const sheets=setup();
    const round=(text:string,i:number)=>settleBoons({sheets,hero,items:[],text,round:i,session:"abc",receipt:readBoons(sheets,hero,text)});
    round("听风系统重塑了肉身，却远在山洞。",1);
    expect(canStandHere(sheets[source],"庭院")).toBe(false);
    round("听风系统来到你身旁。",2);
    expect(canStandHere(sheets[source],"庭院")).toBe(true);
    round("听风系统离开了你。",3);
    expect(canStandHere(sheets[source],"庭院")).toBe(false);
  });
});
