import {describe,it,expect} from 'vitest';
import {palaceCast} from './palace';
import {royalSeats,makeHousehold} from './royal-house';
import {visitAction,visitView} from './town-visit';
import {parseExtensions} from './session-extensions';
import {ruling,type Decision} from './palace-decision';
import {issueUniform} from './palace-uniform';

const me="云舟";
const rows=royalSeats.map((s,i)=>({seat:s.id,name:"萧"+"渊楠月文芷华玉珊岚禾丞卿春松柏陵菡枝露晚晴歌柳"[i],age:22,profile:"在殿边留了一卷边关烽报。",goal:"先查清东宫的旧账",price:8}));
const base={...palaceCast({},me),[me]:{age:30,gender:"男"}};
function withRuling(body:Record<string,unknown>,d:Partial<Decision>){
  Object.defineProperty(body,ruling,{value:{outcome:"accept",line:"当事人点了点头。",take:false,invite:false,promote:false,...d} satisfies Decision});
  return body;
}
function setup(){
  const sheets={...base,...makeHousehold(rows,base,me)};
  let items:any[]=[];
  let ext:any={clock:{day:2,period:1},economy:{wallet:{amount:100,currency:"灵石"}}};
  const act=(op:string,extra:any={},d?:Partial<Decision>)=>{
    const body=d?withRuling({op,...extra},d):{op,...extra};
    const {patch,msg}=visitAction(ext,me,sheets,body,2,.8,items);
    ext=parseExtensions({...ext,...patch});
    if((patch as any).__writtenItems)items=JSON.parse(JSON.stringify((patch as any).__writtenItems));
    return msg;
  };
  const enter=(room:string)=>act("enter",{venue:"palace",room});
  enter("");act("palaceReport",{text:"应召入宫"});enter("court");
  // 新规：普通白身不得直入西殿/后宫；先通过合规内侍籍（报名→回外朝商谈免验）获准通行
  act("palaceApply",{text:"自愿报名入值"},{outcome:"accept",line:"准你先行报到。"});
  enter("court");
  act("palaceInspection",{choice:"bargain",text:"愿勤勉当差，恳请免验",amount:0},{outcome:"accept",take:false,line:"准你假籍上差。"});
  if(!items.length)items=issueUniform("eunuch",me,[],2,1,1);
  enter("court");
  return {act,enter,view:()=>visitView(ext,me,sheets,items),ext:()=>ext,sheets};
}
describe("皇室分宫",()=>{
  it("同书不会重复造人，重名、缺席和非成人条目不能入档",()=>{
    const house=makeHousehold(rows,base,me);
    expect(Object.keys(house).length).toBe(royalSeats.length);
    expect(()=>makeHousehold(rows,{...base,...house},me)).toThrow();
    expect(()=>makeHousehold(rows.slice(1),base,me)).toThrow();
    for(const bad of [{name:me},{age:17},{name:rows[1].name}]) expect(()=>makeHousehold([{...rows[0],...bad},...rows.slice(1)],base,me)).toThrow();
  });
  it("凭宫籍入西殿，一次只见对应寝殿的人，离开再入要重新引见",()=>{
    const g=setup(); expect(()=>g.enter("eastPalace")).toThrow();
    g.act("palaceRoster");expect(g.view().v.room).toBe("west");
    g.act("palaceAudience",{room:"eastPalace"});expect(g.view().people).toEqual([rows[0].name]);
    g.enter("west");expect(()=>g.enter("eastPalace")).toThrow();
    expect(()=>g.act("palaceAudience",{room:"orchid"})).toThrow();
  });
  it("茶钱只交给当值内侍，金额与房间都须核实，受贿不可重复扣款",()=>{
    const g=setup();g.act("palaceRoster");g.enter("harem");
    expect(()=>g.act("palaceBribe",{room:"orchid",amount:-1})).toThrow();
    expect(()=>g.act("palaceBribe",{room:"orchid",amount:99999})).toThrow();
    expect(()=>g.act("palaceTry",{room:"orchid",approach:"sneak"})).toThrow(/夜/);
    const before=g.ext().economy.wallet.amount;
    g.act("palaceBribe",{room:"orchid",amount:9},{outcome:"accept",take:true,line:"内侍接过茶钱，引你入内。"});
    expect(g.ext().economy.wallet.amount).toBe(before-9);
    expect(g.view().v.room).toBe("orchid");expect(g.view().people).toHaveLength(1);
    expect(()=>g.act("palaceBribe",{room:"orchid",amount:9},{outcome:"accept",take:true,line:"又来？"})).toThrow();
  });
});

  it("白日通报由本宫内侍陪同，入夜另走潜行，次日收回私室准入",()=>{
    const g=setup();g.act("palaceRoster");g.enter("harem");
    g.act("palaceAudience",{room:"orchid"});
    expect(g.view().people).toEqual([rows[4].name,rows[10].name]);
    g.enter("harem");g.act("night");
    expect(()=>g.act("palaceAudience",{room:"lotus"})).toThrow();
    g.act("palaceObserve");
    g.act("palaceTry",{room:"lotus",approach:"sneak",plan:"趁换防，从西门绕道，借树影掩护，屏息潜行。"},{outcome:"accept",line:"你压低脚步，避开了巡灯。"});
    expect(g.view().v.room).toBe("lotus");
    expect(g.view().palace?.hidden).toBe(true);
    expect(g.view().people).toEqual([rows[5].name]);
    g.act("dawn");expect(g.view().v.room).toBe("court");
    expect(()=>g.enter("lotus")).toThrow();
  });
  it("失手走原有的卫所收押流程，死者与缺值内侍不可被邀请",()=>{
    const g=setup();g.act("palaceRoster");g.enter("harem");
    g.ext().deaths={[rows[10].name]:{round:1},[rows[5].name]:{round:2}};
    expect(()=>g.act("palaceBribe",{room:"orchid",amount:9})).toThrow();
    expect(()=>g.act("palaceAudience",{room:"lotus"})).toThrow();
    g.act("night");const {patch}=visitAction(g.ext(),me,g.sheets,withRuling({op:"palaceTry",room:"orchid",approach:"sneak"},{outcome:"caught",line:"值守喝道：站住！"}),3,0,[]);
    expect(patch.townVisit?.venue).toBe("justice");
  });
