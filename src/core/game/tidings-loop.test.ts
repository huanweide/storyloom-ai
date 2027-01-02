import {describe,it,expect} from "vitest";
import {brothelSheetsSeed,emptyBrothelState} from "./brothel";
import {worldStep,worldView} from "./rain-world";
import {towerView} from "./rain-tower";
import {visitState} from "./town-visit";
import {deal,projectNews,type NewsContext} from "./tidings-trade";
import {advanceWorkshops} from "./workshop-story";
import {tickMarket} from "./workshop-market";
import type {Shop,WorkshopBook} from "./workshop";
import {captureShelf,advanceTidings} from "./tidings-moves";
import {recordTableTalk} from "./tidings-talk";
import {heard,ledger,originate,tell,knownWords,recordWords} from "./tidings-network";
import {fieldWitness} from "./tidings-field";
import {parseExtensions,serializeExtensions} from "./session-extensions";
import {previewTidings,applyTidings} from "./tidings-story";
import {advanceClock} from "./world-clock";
const city="落石镇";
const hall=()=>visitState({venue:"brothel",room:"hall"});
function street(){
  const shop:Shop={kind:"sword",keeper:"洪师傅",day:3,ready:1,city,orders:[],stock:{断刃:3,净布:3,泉水:3},news:""};
  const book:WorkshopBook={city,serial:0,revision:1,shops:[shop],skill:{}};
  const c:NewsContext={session:"tower0session",round:6,me:"游商",sheets:{
    游商:{name:"游商",money:130,age:27,status:{stamina:80}},
    洪师傅:{name:"洪师傅",role:"铸剑师",location:city,money:7,craftPost:city+"/sword"},
    方舟:{name:"方舟",role:"渡口脚夫",location:"西渡口",relations:{九娘:{level:1}},rain:{visits:2}},
    卢三:{name:"卢三",role:"镖师",location:city,money:130,isTownNpc:true},
    郭掌柜:{name:"郭掌柜",role:"商人",location:city,money:130,isTownNpc:true},
    ...brothelSheetsSeed()
  },items:[],ext:{workshops:book,townVisit:hall(),brothel:{...emptyBrothelState(),entered:true},
    clock:{day:2,period:0},places:{current:city,parents:{西渡口:city}},economy:{wallet:{currency:"银两",amount:130}}}};
  tickMarket(c,book,shop,1,2);
  captureShelf(c,shop,2);
  const item=c.items.find(x=>x.craft)!;
  const word=ledger(c).records.find(r=>r.event==="made:"+item.craft!.id)!;
  return {c,item,word,shop};
}
function listen(c:NewsContext){
  for(const name of ["hide","listen"])worldStep(c,{op:"tower_"+name,id:towerView(c)?.group?.token});
}
describe("同档回放，渡口有人捎信才有花厅里的话",()=>{
  it("只听、转卖、亲查的结果不同，回场和重读都只认原来那一件",()=>{
    const {c,item,word}=street();
    expect(heard(word,"九娘")).toBe(false);
    c.ext.clock={day:2,period:2};advanceTidings(c);
    expect(heard(word,"方舟")).toBe(true);
    expect(heard(word,"九娘")).toBe(false);
    c.ext.clock={day:3,period:1};advanceWorkshops(c,false);
    expect(heard(word,"九娘")).toBe(true);
    expect(heard(word,c.me)).toBe(false);
    listen(c);
    expect(heard(word,c.me)).toBe(true);
    expect(projectNews(c,"book").notes[0].claim).toContain(item.name);
    expect(worldView(c).book.some(r=>r.thread)).toBe(false);
    const branches=["旁观","转卖","查验"].map(route=>{
      const s=structuredClone(c);
      s.ext.townVisit=visitState({venue:"merchant-street",room:"sword",bond:["卢三"]});
      if(route!=="旁观"){
        const plan=previewTidings(s,route==="转卖"?"把"+item.name+"的消息卖给卢三":"亲自查证"+item.name+"的消息",route==="转卖"?"卢三":undefined)!;
        const result=applyTidings(s,plan);
        expect(result).toContain(route==="转卖"?"卢三":"价签");
      }
      s.ext.clock=advanceClock(s.ext.clock,2);
      advanceWorkshops(s,false);
      const read=()=>s.items.find(x=>x.craft?.id===item.craft!.id)!;
      const holder=read().owner;
      const after=s.ext.economy.wallet.amount;
      s.ext=parseExtensions(JSON.parse(JSON.stringify(serializeExtensions(s.ext as never))));
      advanceWorkshops(s,false);advanceWorkshops(s,false);
      expect(read().owner).toBe(holder);
      expect(s.ext.economy.wallet.amount).toBe(after);
      expect(s.items.filter(x=>x.craft?.id===item.craft!.id)).toHaveLength(1);
      const shop=s.ext.workshops.shops[0];
      return {route,holder,wallet:after,stock:shop.market.onShelf.includes(item.craft!.id),receipts:shop.market.receipts.length,news:shop.news};
    });
    expect(branches.map(x=>x.holder)).toEqual(["洪师傅","卢三","洪师傅"]);
    expect(branches[1].wallet).toBeGreaterThan(130);
    expect(branches.map(x=>x.receipts)).toEqual([0,1,0]);
    expect(branches.map(x=>x.stock)).toEqual([true,false,true]);
    expect(branches[1].news).toContain("空钩");
    console.log("同档三路",JSON.stringify({line:word.edges.map(e=>[e.from,e.to]),branches}));
  });
  it("有本地往来才送得到，没有交情的账房不能替楼里收信",()=>{
    const {c}=street();
    delete c.sheets.方舟;
    c.sheets={异地商人:{location:"松月镇",role:"行商",rain:{visits:2}},李账房:{role:"客栈账房",location:city},...c.sheets};
    fieldWitness(c,{id:"field:barge:n1",name:"王合",role:"船工",city,place:"南渡口"},{key:"barge.0",name:"药篓"},"南渡口刚卸了一篓药材。");
    c.ext.clock={day:3,period:2};advanceTidings(c);
    expect(knownWords(c,"钱算子").join("")).toContain("药材");
    expect(knownWords(c,"李账房")).toEqual([]);
    expect(knownWords(c,"异地商人")).toEqual([]);
    expect(knownWords(c,c.me)).toEqual([]);
  });
  it("半句可以复述，不能查出没听过的刀名，旧差事也不能调走原件",()=>{
    const {c,word,item}=street();
    tell(c,word,"洪师傅","小满",{kind:"relay",said:"听人提过，"+word.claim});
    recordTableTalk(c,["小满"],word.key,"overhear");
    c.ext.townVisit=visitState({venue:"merchant-street",room:"sword",bond:["卢三"]});
    const v=projectNews(c,"room"),person=v.people.find(p=>p.name==="卢三")!;
    expect(v.notes[0].claim).not.toContain(item.name);
    expect(()=>deal(c,{op:"investigate",key:"n0"},"room")).toThrow();
    deal(c,{op:"share",person:person.id,key:"n0"},"room");
    ledger(c).jobs.push({kind:"seek",key:word.key,at:5,due:7,city,who:"卢三"});
    c.ext.clock={day:2,period:3};advanceTidings(c);
    expect(c.items.find(x=>x.craft?.id===item.craft!.id)?.owner).toBe("洪师傅");
    expect(c.sheets.卢三.money).toBe(130);
  });
  it("换标点或空格的同一句仍记原来路，蒙面售话不会署上真名",()=>{
    const {c}=street();
    c.ext.townBag={面具:1};c.ext.justice={masked:true};
    const w=recordWords(c,c.me,"洪师傅","渡口，今夜有药商收购野参。","锻造坊",true)!;
    expect(w.edges[0].voice).not.toBe(c.me);
    expect(recordWords(c,c.me,"郭掌柜","渡口今夜，有药商收购 野参","锻造坊",true)).toBe(w);
    expect(knownWords(c,c.me)).toHaveLength(1);
  });
  it("从幻听到的物件名、半句话、过期的屏幕和未来才到的口信都不能成交",()=>{
    const {c,word}=street();
    c.ext.townVisit=visitState({venue:"merchant-street",room:"sword",bond:["卢三"]});
    tell(c,word,"洪师傅",c.me,{kind:"talk",at:10});
    expect(projectNews(c,"book").notes).toEqual([]);
    const masked=structuredClone(c),seen=ledger(masked).records[0];
    seen.edges.unshift({at:4,said:"那边有个动静。",voice:"脚夫",from:seen.actor,to:c.me,kind:"talk",partial:true,open:true});
    expect(projectNews(masked,"book").notes[0].claim).toBe("那边有个动静。");
    c.ext.clock={day:3,period:2};
    expect(previewTidings(c,"我把七色灵草的消息卖给卢三","卢三")?.op).not.toBe("sell");
    c.sheets.卢三.location="外城";
    expect(projectNews(c,"room").people.map(p=>p.name)).not.toContain("卢三");
  });
  it("异地委托谈不拢就不收钱，委托同城查到实价后才递回话",()=>{
    const {c,word}=street();
    c.ext.townVisit=visitState({venue:"merchant-street",room:"sword",bond:["郭掌柜"]});
    const ghost=originate(c,{actor:"方舟",claim:"外城码头昨天卸了一批货。",city:"外城",place:"渡口",open:true});
    tell(c,ghost,"方舟",c.me,{kind:"talk"});
    const hire=(topic:string)=>{const v=projectNews(c,"room");return deal(c,{op:"hire",person:v.people.find(x=>x.name==="郭掌柜")!.id,key:v.notes.find(n=>n.claim.includes(topic))!.key},"room")};
    expect(()=>hire("外城")).toThrow();
    expect(c.ext.economy.wallet.amount).toBe(130);
    tell(c,word,"洪师傅",c.me,{kind:"talk"});
    expect(hire("雁翎刀")).toContain("脚钱");
    expect(c.ext.economy.wallet.amount).toBe(124);
    expect(knownWords(c,c.me).join("")).not.toContain("价签");
    c.ext.clock={day:3,period:0};advanceTidings(c);
    expect(knownWords(c,c.me).join("")).toContain("价签");
    expect(c.ext.economy.wallet.amount).toBe(124);
  });
});
