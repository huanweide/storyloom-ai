import { it, expect, describe } from "vitest";
import { buildSagaPayload } from "./world-setup";
import { seedBoons, settleBoons, boonContext, readBoons } from "./boon";
import { canStandHere } from "./boon-presence";
import { battleStats } from "./study-loadout";
import { isAcquainted, setupAcquaintances } from "./world-acquaintance";

const hero = "沈砚";
const origin = "掌声簿";
function world() {
  const snap = { characters:[{name:hero,role:"主角",background:"身份：首徒；所属势力：青山宗；随身物品：洗髓丹×2、玄铁剑；已掌握：《九阳真经》；境界：筑基"}],
    lore:[{title:"你的依仗 · 掌声簿",content:"随身灵识：掌声簿。性格：毒舌。每次赢得满堂彩才会发奖。"}] };
  const sheets = seedBoons(snap,hero);
  const items:any[] = [];
  const turn = (text:string,round=1,session="a",blocked=false) => {
    const receipt = readBoons(sheets,hero,text);
    settleBoons({sheets,hero,items,receipt,round,session,blocked,text});
    return receipt;
  };
  return {snap,sheets,items,turn,player:sheets[hero]};
}
describe("开局",()=>{
  it("探讨采纳的依仗保留来历",()=>{
    const p=buildSagaPayload([{id:"x",step:"golden_finger",kind:"world",title:"折光镜",content:"随身灵识：折光镜。性格：谨慎。"} as any]);
    expect(seedBoons(p,hero)["折光镜"].companion.host).toBe(hero);
  });
  it("人设、势力、师承、物品与跨章",()=>{
    const {snap,sheets,items,turn,player}=world();
    expect(isAcquainted(setupAcquaintances(snap),hero,origin)).toBe(true);
    expect(sheets[origin].personality).toContain("毒舌");
    expect(player.faction).toBe("青山宗");
    expect(player.role).toBe("首徒");
    expect(player.realm).toBe("筑基");
    expect(battleStats(player).hp).toBeGreaterThan(124);
    turn("雨声"); turn("风声",1,"b");
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({name:"洗髓丹",quantity:2,usable:{kind:"heal"}});
    expect(items[1].slot).toBe("weapon");
  });
  it.each(["经济系统","修炼系统","交通系统","境界体系"])("世界设定 %s 不变成同伴",title=>{
    expect(seedBoons({lore:[{title,content:"故事里的公共规则"}]},hero)[title]).toBeUndefined();
  });
  it("小说中的戒灵与角色背景",()=>{
    const sheets=seedBoons({characters:[{name:"药老",role:"随身老爷爷",background:"残魂，曾炼丹。"}]},hero);
    expect(sheets.药老.companion.host).toBe(hero);
  });
});
describe("正文奖励",()=>{
  it.each(["叮！恭喜宿主获得回春丹×3！","叮叮叮！奖励已发放：回春丹三枚。","【掌声簿·发放】物品「回春丹」×3","【系统提示】你获得了三枚回春丹。","叮！任务完成，奖励：回春丹 x 3。"])("%s",text=>{
    const {turn,items}=world();
    turn(text); turn(text);
    expect(items.filter(x=>x.name==="回春丹")).toMatchObject([{quantity:3}]);
  });
  it.each(["叮！你未获得回春丹","叮！你没有获得回春丹","叮！若获胜，可获得回春丹","叮！任务失败。奖励：回春丹","叮！预计奖励：回春丹","叮！获得回春丹失败","叮！李四获得回春丹","叮！奖励已发给李四：回春丹","叮！你将获得回春丹","叮！你曾获得回春丹","叮！恭喜他获得回春丹","叮！你获得回春丹的机会","他模仿道：“叮！获得回春丹。”","你幻想着叮！获得回春丹。","叮！请领取奖励：回春丹","叮！奖励尚未发放：回春丹","叮！奖励已取消：回春丹","叮！可领取：回春丹","叮！你已领取过回春丹","获得回春丹","【他人系统·发放】物品「回春丹」"])("忽略 %s",text=>{
    const {turn,items}=world();turn(text);
    expect(items).toHaveLength(2);
  });
  it("一次性首奖跨章去重，普通同名可再发",()=>{
    const {turn,items}=world();
    for(const session of ["a","b"]){
      turn("【掌声簿·发放】首次通关奖励：回春丹×2",1,session);
      turn("叮！获得回春丹×2",2,session);
    }
    expect(items.filter(i=>i.name==="回春丹").reduce((n,i)=>n+i.quantity,0)).toBe(6);
  });
  it("灌顶、秘籍、修为、增益各走真实规则",()=>{
    const {turn,items,player}=world();
    const base=battleStats(player);
    turn("【掌声簿·发放】秘籍《流星剑谱》；掌握《听潮掌》；修为+200；增益「风动」速度+8持续2回合。");
    expect(player.abilities).toEqual(expect.arrayContaining(["九阳真经","听潮掌"]));
    expect(player.abilities).not.toContain("流星剑谱");
    expect(items.at(-1).usable.kind).toBe("manual");
    expect(player.cultivation).toMatchObject({points:320,realm:"金丹"});
    expect(battleStats(player).hp).toBeGreaterThan(base.hp);
    expect(battleStats(player).speedBonus).toBe(base.speedBonus+8);
    turn("转身",2);turn("转身",2);
    expect(battleStats(player).speedBonus).toBe(base.speedBonus+8);
    turn("退下",3);
    expect(battleStats(player).speedBonus).toBe(base.speedBonus);
  });
  it("失败回合记事但不发奖",()=>{
    const {turn,items}=world();turn("叮！获得回春丹",1,"a",true);
    expect(items).toHaveLength(2);
  });
  it("肉身与到场缺一不可，保留旧事",()=>{
    const {turn,sheets}=world();
    turn("掌声簿说，将来若能重塑肉身便好了。");
    expect(canStandHere(sheets[origin],"山洞")).toBe(false);
    turn("掌声簿重塑肉身，站到你身旁。",2);
    expect(canStandHere(sheets[origin],"山洞")).toBe(true);
    expect(canStandHere({status:{location:"地牢"}},"山洞")).toBe(false);
    expect(boonContext(sheets,hero)).toContain("站到你身旁");
  });
});
