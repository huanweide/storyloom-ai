import {describe,expect,it} from "vitest";
import {buyNpcMasks} from "./npc-mask-purchase";
import {visibleFighterCard} from "./battle-formation";

function market(card:Record<string,any>={}) {
  const actor:Record<string,any>={location:"黑市 · 巷口",money:35,goal:"夜探内院，得先蒙面",...card};
  const sheets:Record<string,any>={阿飞:{money:80},沈七:actor,柳姨:{role:"掌柜",money:30}};
  const ext:Record<string,any>={clock:{day:3,period:2,clockVersion:2},economy:{wallet:{amount:80,currency:"灵石"}}};
  return {sheets,items:[] as any[],ext,me:"阿飞",round:4,session:"s",place:"客栈",present:[] as string[]};
}

describe("NPC 在黑市买面具",()=>{
  it("真到巷口、有钱并打算隐匿时才扣款，自存购买记录，不写公共见闻",()=>{
    const c=market(),items=c.items;
    buyNpcMasks(c);
    expect(c.sheets.沈七.marketMask).toEqual({source:"黑市",paid:16,worn:true,round:4});
    expect(c.sheets.沈七.money).toBe(19);
    expect(c.items).toBe(items);
    expect(c.items).toMatchObject([{name:"灵石",owner:"沈七",quantity:19}]);
    expect(c.sheets.沈七.maskPurchase.line).toContain("黑市");
    expect(c.ext.economy.wallet.amount).toBe(80);
    expect(c.ext.npcEvents).toBeUndefined();
    expect(c.ext.townBag).toBeUndefined();
    expect(c.sheets.柳姨.marketMask).toBeUndefined();
  });
  it.each([
    {money:15},{money:undefined},{money:-5},{money:0},{money:"无"},
    {location:"青楼"},{location:"打算去黑市"},{location:"未知"},
    {goal:"听说黑市有面具"},{goal:"不打算蒙面"},{goal:"替人送信",masked:true},
    {dead:true},{imprisoned:true},{battleCaptive:{holder:"甲"}},{unconscious:true},
    {travelling:true},{sleeping:true},{away:true},{missing:true},{forSale:true},
  ])("不补钱，不瞬移，不给普通路人或失去行动能力的人发面具 %o",attrs=>{
    const c=market(attrs),before=structuredClone(c);
    buyNpcMasks(c);
    expect(c).toEqual(before);
  });
  it("当前行程与黑市现场可分别作证，未来行程、被截留和关门不算",()=>{
    const c=market({origin:"town-resident",streetSlot:-2,citySlot:0,arrival:1,streetSeed:1,location:"",goal:"",cityPlan:{day:3,place:"黑市",purpose:"买面具"}});
    buyNpcMasks(c);
    expect(c.sheets.沈七.marketMask?.paid).toBe(16);
    const other=market({location:"",cityPlan:{day:4,place:"黑市",purpose:"买面具"}});
    buyNpcMasks(other);
    expect(other.sheets.沈七.marketMask).toBeUndefined();
    other.place="黑市";other.present=["沈七"];
    other.ext.clock.period=0;
    buyNpcMasks(other);
    expect(other.sheets.沈七.marketMask).toBeUndefined();
    other.ext.clock.period=2;
    buyNpcMasks(other);
    expect(other.sheets.沈七.marketMask?.paid).toBe(16);
  });
  it("实物钱币优先并同步，零余额不从旧卡回填",()=>{
    const c=market({money:80,spiritStones:80});
    c.items.push({name:"灵石",owner:"沈七",quantity:16,category:"currency"});
    buyNpcMasks(c);
    expect(c.sheets.沈七).toMatchObject({money:0,spiritStones:0});
    expect(c.items).toMatchObject([{name:"灵石",owner:"沈七",quantity:0}]);
    delete c.sheets.沈七.marketMask;c.round++;
    buyNpcMasks(c);
    expect(c.sheets.沈七.marketMask).toBeUndefined();
  });
  it("摘下可重戴，打碎同轮不再买，再次到店可花真钱重购",()=>{
    const c=market();
    buyNpcMasks(c);
    c.sheets.沈七.marketMask.worn=false;c.round++;
    buyNpcMasks(c);
    expect(c.sheets.沈七.money).toBe(19);
    expect(c.sheets.沈七.marketMask.worn).toBe(false);
    delete c.sheets.沈七.marketMask;
    c.sheets.沈七.location="客栈";buyNpcMasks(c);
    c.sheets.沈七.location="黑市";c.round++;buyNpcMasks(c);
    expect(c.sheets.沈七.money).toBe(3);
    delete c.sheets.沈七.marketMask;
    c.sheets.沈七.money=60;c.items[0].quantity=60;
    buyNpcMasks(c);
    expect(c.sheets.沈七.marketMask).toBeUndefined();
    expect(c.sheets.沈七.money).toBe(60);
  });
  it("旁观角色卡不会暴露购买及私人评价",()=>{
    const card={name:"沈七",marketMask:{paid:16},maskPurchase:{line:"独自买了面具"},oathOpinions:{阿飞:"失信"}};
    expect(visibleFighterCard(card,"沈七","阿飞")).toEqual({name:"沈七"});
    expect(visibleFighterCard(card,"沈七","沈七")).toHaveProperty("marketMask");
  });
});
it("本人有隐蔽需要与听说、打听或阻止别人买面具须区分",()=>{
 const c=market({goal:"去会旧友，不想被认出来"});
 Object.assign(c.sheets,{
   甲:{location:"黑市",goal:"阻止别人买面具",money:35},
   乙:{location:"黑市",goal:"听说有人在买面具",money:35},
   丙:{location:"黑市",goal:"打听谁买过面具",money:35},
   丁:{location:"黑市",goal:"不需要面具",money:35},
 });
 buyNpcMasks(c);
 expect(c.sheets.沈七.money).toBe(19);
 for(const n of ["甲","乙","丙","丁"]) expect(c.sheets[n].money).toBe(35);
});
it("拒绝作为货币的任务道具或被藏起的货币，不能从旧人物余额补交",()=>{
 for(const patch of [{hidden:true},{category:"quest"},{quantity:-1},{equipped:true}]){
   const c=market({money:99});
   c.items.push({name:"灵石",owner:"沈七",quantity:20,category:"currency",...patch});
   const before=structuredClone(c);
   buyNpcMasks(c);
   expect(c).toEqual(before);
 }
});
it("同轮重复进入结算不重购，别人的钱不参与扣款",()=>{
 const c=market({money:50});
 c.items.push({name:"灵石",owner:"阿飞",quantity:80,category:"currency"},{name:"灵石",owner:"柳姨",quantity:35,category:"currency"});
 buyNpcMasks(c);buyNpcMasks(c);
 expect(c.sheets.沈七.money).toBe(34);
 expect(c.items.map(i=>i.quantity)).toEqual([80,35,34]);
});

describe("只执行本人当下的购置或隐匿意图",()=>{
 it.each([
   "拒绝买面具","绝不买面具","我不买面具","不愿蒙面","调查刺杀案","追查蒙面人","不愿隐瞒身份",
   "拒绝蒙面，打算堂堂正正见他","我拒绝买面具，改天再说","别买面具","不肯戴面具",
   "缉拿蒙面刺客","蒙面人跑到哪里去了","蒙面客曾教我一招","行刺案的卷宗丢了","调查谁在夜探内院",
   "我打算追查伏击的幕后主使","躲开伏击","防备刺杀","调查他为何隐瞒身份",
   "同伴说要买面具","柳姨打算买面具","听见陆九说，我想蒙面","有人嘱咐：买面具",
   "拿到信上写着‘买面具’","替陆九买一张面具","帮师弟买面具","给柳姨买面具",
   "我去黑市买面具送给师父","买面具，送给陆九","我要买面具给柳姨","帮人遮面","帮别人隐瞒身份",
   "昨天买了面具","我已经买面具了","我能买面具吗？","要不要买面具","如果买面具，会不会被认出来",
   "还没想好，是不是该蒙面","若被追杀，就去买面具","请你买面具","我要买面具的绳子",
 ] )("不应自动花钱：%s",goal=>{
   const c=market({goal}),before=structuredClone(c);
   buyNpcMasks(c);
   expect(c).toEqual(before);
 });
 it.each(["买面具","去黑市购置一张覆面面具","我打算戴上面具","沈七亲自来买一副面具","不愿被认出来","本人要伪装身份","准备蒙面潜入","我要遮面","打算伏击陆云","我去夜探内院","得先蒙面"])("本人需求：%s",goal=>{
   const c=market({goal});
   buyNpcMasks(c);
   expect(c.sheets.沈七.money).toBe(19);
 });
 it("旧愿望不能覆盖眼下的拒绝",()=>{
   const c=market({intent:"我不买面具"});
   buyNpcMasks(c);
   expect(c.sheets.沈七.money).toBe(35);
 });
 it("上一回合购入后在原地破碎，原意图不重复扣，离店再到可重新付钱",()=>{
   const c=market({money:80});
   buyNpcMasks(c);
   delete c.sheets.沈七.marketMask;
   c.round++;
   buyNpcMasks(c);
   expect(c.sheets.沈七.money).toBe(64);
   c.sheets.沈七.location="酒楼";c.round++;
   buyNpcMasks(c);
   c.sheets.沈七.location="黑市";c.round++;
   buyNpcMasks(c);
   expect(c.sheets.沈七.money).toBe(48);
 });
});
it("位置暂未详或跨日原地停留，都不是离店重购",()=>{
 const c=market({money:80});
 buyNpcMasks(c);
 delete c.sheets.沈七.marketMask;
 c.round++;c.sheets.沈七.location="未详";
 buyNpcMasks(c);
 c.round++;c.ext.clock.day++;c.sheets.沈七.location="黑市";
 buyNpcMasks(c);
 expect(c.sheets.沈七.money).toBe(64);
 c.round++;c.sheets.沈七.intent="补买一副面具";
 buyNpcMasks(c);
 expect(c.sheets.沈七.money).toBe(48);
 delete c.sheets.沈七.marketMask;c.round++;
 buyNpcMasks(c);
 expect(c.sheets.沈七.money).toBe(48);
});
